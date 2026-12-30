import { db } from '../../db/db';
import { getSettings, normTicker, saveEarningsDates, saveFetchedFundamentals, saveStatements } from '../../db/repositories';
import { toISODate, todayISO } from '../../domain/dates';
import { cagrPct } from '../../domain/intrinsic';
import { qualityFromStatements } from '../../domain/quality';
import type { Fundamentals, FundamentalsData, FundamentalsField, QualityData, QuoteProviderId } from '../../domain/types';
import { PROVIDERS, ProviderError, getJson, num } from '../quotes/providers';
import { acquireSlot } from '../quotes/quoteService';

/**
 * Datos fundamentales para el análisis de valor intrínseco. Igual que las cotizaciones,
 * se consultan directo desde el navegador con la API key del usuario (solo se envía el ticker).
 * Finnhub va siempre primero. Alpha Vantage (25 llamadas/día) solo se consulta si Finnhub no está
 * configurado o falla, o para el FFO de los REITs, que Finnhub no informa.
 * Los fundamentales cambian con cada balance trimestral: se reconsultan como máximo cada 7 días.
 */

export const FUNDAMENTALS_TTL_DAYS = 7;
const FIELDS: FundamentalsField[] = ['eps', 'bookValuePerShare', 'fcfPerShare', 'growthPct', 'dividendPerShare', 'ffoPerShare'];
/** Campos que buscamos siempre; el FFO solo hace falta si la empresa es un REIT. */
const CORE: FundamentalsField[] = ['eps', 'bookValuePerShare', 'fcfPerShare', 'growthPct', 'dividendPerShare'];

interface Partial_ {
  data: FundamentalsData;
  sources: Partial<Record<FundamentalsField, string>>;
  quality?: QualityData;
  currency?: string;
  /** Clasificación como REIT según el proveedor (undefined si no la informa). */
  isReit?: boolean;
  reitSource?: string;
  /** Fallas parciales: lo que sí se obtuvo se conserva. */
  errors?: string[];
}

type FundamentalsFetcher = (symbol: string, key: string, ctx: { price?: number; signal?: AbortSignal; skipGrowth?: boolean }) => Promise<Partial_>;

const REVENUE_PROXY = 'aproximado con ingresos';
/** El crecimiento guardado es el de los ingresos porque no había del BPA. */
export const isRevenueGrowthProxy = (f: Fundamentals | undefined): boolean => !!f?.sources?.growthPct?.includes(REVENUE_PROXY);

const enc = encodeURIComponent;
const pick = (m: Record<string, unknown>, keys: string[]): { v: number; k: string } | undefined => {
  for (const k of keys) {
    const v = num(m[k]);
    if (v !== undefined && v !== 0) return { v, k };
  }
  return undefined;
};

// Finnhub — https://finnhub.io/docs/api/company-basic-financials (plan gratuito)
const finnhub: FundamentalsFetcher = async (symbol, key, { price, signal }) => {
  const { body } = await getJson(`https://finnhub.io/api/v1/stock/metric?symbol=${enc(symbol)}&metric=all&token=${enc(key)}`, signal);
  const b = body as Record<string, unknown>;
  if (b?.error) throw new ProviderError(String(b.error), /key|access/i.test(String(b.error)) ? 'auth' : 'other');
  const m = (b?.metric ?? {}) as Record<string, unknown>;
  if (!Object.keys(m).length) throw new ProviderError(`Sin datos fundamentales para ${symbol}`, 'notfound');
  const out: Partial_ = { data: {}, sources: {} };
  const set = (f: FundamentalsField, r: { v: number; k: string } | undefined, label = r?.k) => {
    if (r) {
      out.data[f] = r.v;
      out.sources[f] = `Finnhub (${label})`;
    }
  };
  set('eps', pick(m, ['epsTTM', 'epsInclExtraItemsTTM', 'epsExclExtraItemsTTM', 'epsBasicExclExtraItemsTTM', 'epsAnnual']));
  set('bookValuePerShare', pick(m, ['bookValuePerShareQuarterly', 'bookValuePerShareAnnual']));
  set('growthPct', pick(m, ['epsGrowth5Y', 'epsGrowth3Y']));
  if (out.data.growthPct === undefined) {
    // Con pérdidas en el año base no hay crecimiento del BPA: se aproxima con el de los ingresos.
    const rev = pick(m, ['revenueGrowth5Y', 'revenueGrowth3Y']);
    if (rev) set('growthPct', rev, `${REVENUE_PROXY}: ${rev.k}`);
  }
  set('dividendPerShare', pick(m, ['dividendPerShareTTM', 'dividendsPerShareTTM', 'dividendPerShareAnnual']));
  if (out.data.dividendPerShare === undefined && price) {
    const y = pick(m, ['currentDividendYieldTTM', 'dividendYieldIndicatedAnnual']);
    if (y) set('dividendPerShare', { v: (y.v / 100) * price, k: y.k }, `${y.k} × precio`);
  }
  const fcf = pick(m, ['freeCashFlowPerShareTTM', 'fcfPerShareTTM']);
  if (fcf) set('fcfPerShare', fcf);
  else if (price) {
    const pfcf = pick(m, ['pfcfShareTTM', 'pfcfShareAnnual']);
    if (pfcf && pfcf.v > 0) set('fcfPerShare', { v: price / pfcf.v, k: pfcf.k }, `precio / ${pfcf.k}`);
  }
  // Ratios de calidad: vienen en la misma respuesta. El "ROI" de Finnhub es el retorno sobre el capital invertido.
  out.quality = {};
  const QUALITY: [keyof QualityData, string][] = [
    ['profitMarginTtm', 'netProfitMarginTTM'],
    ['profitMargin5y', 'netProfitMargin5Y'],
    ['grossMarginTtm', 'grossMarginTTM'],
    ['grossMargin5y', 'grossMargin5Y'],
    ['roicTtm', 'roiTTM'],
    ['roic5y', 'roi5Y'],
    ['revenueGrowth1y', 'revenueGrowthTTMYoy'],
    ['revenueGrowth3y', 'revenueGrowth3Y'],
    ['revenueGrowth5y', 'revenueGrowth5Y'],
  ];
  for (const [k, name] of QUALITY) {
    const v = num(m[name]);
    if (v !== undefined) out.quality[k] = v;
  }
  // Industria (para detectar REITs): una llamada más, barata en el plan gratuito.
  try {
    const { body: prof } = await getJson(`https://finnhub.io/api/v1/stock/profile2?symbol=${enc(symbol)}&token=${enc(key)}`, signal);
    const industry = (prof as Record<string, unknown>)?.finnhubIndustry;
    if (typeof industry === 'string' && industry) {
      out.isReit = /real estate|reit/i.test(industry);
      out.reitSource = `Finnhub (industria: ${industry})`;
    }
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
  }
  return out;
};

// Alpha Vantage — OVERVIEW + CASH_FLOW + EARNINGS (3 llamadas; plan gratuito 25/día)
async function avCall(fn: string, symbol: string, key: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const { body } = await getJson(`https://www.alphavantage.co/query?function=${fn}&symbol=${enc(symbol)}&apikey=${enc(key)}`, signal);
  const b = (body ?? {}) as Record<string, unknown>;
  const info = (b.Note ?? b.Information ?? b['Error Message']) as string | undefined;
  if (info) throw new ProviderError(info, /rate|limit|frequency|per day/i.test(info) ? 'rate' : /apikey|api key/i.test(info) ? 'auth' : 'other');
  if (!Object.keys(b).length) throw new ProviderError(`Sin datos fundamentales para ${symbol}`, 'notfound');
  return b;
}

const alphavantage: FundamentalsFetcher = async (symbol, key, { signal, skipGrowth }) => {
  const p = PROVIDERS.alphavantage;
  const errors: string[] = [];
  const out: Partial_ = { data: {}, sources: {}, errors };
  // Una llamada fallida (p. ej. endpoint premium) no descarta lo que trajeron las otras.
  const partialFailure = (e: unknown) => {
    if ((e as Error).name === 'AbortError') throw e;
    if ((e as ProviderError).kind !== 'notfound') errors.push((e as Error).message);
  };
  await acquireSlot(p, signal);
  const ov = await avCall('OVERVIEW', symbol, key, signal);
  out.currency = typeof ov.Currency === 'string' ? ov.Currency : undefined;
  const eps = num(ov.EPS);
  if (eps !== undefined) (out.data.eps = eps), (out.sources.eps = 'Alpha Vantage (EPS TTM)');
  const bv = num(ov.BookValue);
  if (bv !== undefined && bv !== 0) (out.data.bookValuePerShare = bv), (out.sources.bookValuePerShare = 'Alpha Vantage (BookValue)');
  const dps = num(ov.DividendPerShare);
  if (dps !== undefined) (out.data.dividendPerShare = dps), (out.sources.dividendPerShare = 'Alpha Vantage (DividendPerShare)');
  const shares = num(ov.SharesOutstanding);
  if (typeof ov.Industry === 'string' && ov.Industry) {
    out.isReit = /\bREIT\b|REAL ESTATE INVESTMENT TRUST/i.test(ov.Industry);
    out.reitSource = `Alpha Vantage (industria: ${ov.Industry})`;
  }

  try {
    await acquireSlot(p, signal);
    const cf = await avCall('CASH_FLOW', symbol, key, signal);
    out.quality = qualityFromStatements({ cashFlow: cf });
    const last = (cf.annualReports as Record<string, string>[] | undefined)?.[0];
    const ocf = num(last?.operatingCashflow);
    const capex = num(last?.capitalExpenditures);
    if (last && ocf !== undefined && capex !== undefined && shares) {
      out.data.fcfPerShare = (ocf - Math.abs(capex)) / shares;
      out.sources.fcfPerShare = `Alpha Vantage (flujo operativo − capex ${last.fiscalDateEnding?.slice(0, 4)})`;
    }
    // FFO aproximado = beneficio neto + depreciación (no descuenta ganancias por venta de propiedades).
    const ni = num(last?.netIncome);
    const da = num(last?.depreciationDepletionAndAmortization);
    if (last && ni !== undefined && da !== undefined && shares) {
      out.data.ffoPerShare = (ni + da) / shares;
      out.sources.ffoPerShare = `Alpha Vantage, aproximado: (beneficio neto + depreciación) / acciones ${last.fiscalDateEnding?.slice(0, 4)}`;
    }
  } catch (e) {
    partialFailure(e);
  }
  if (skipGrowth) return out;

  try {
    await acquireSlot(p, signal);
    const ea = await avCall('EARNINGS', symbol, key, signal);
    let years = ((ea.annualEarnings as { fiscalDateEnding: string; reportedEPS: string }[] | undefined) ?? []).filter((r) => num(r.reportedEPS) !== undefined);
    // El primer registro suele ser el ejercicio en curso (incompleto): se descarta si su cierre difiere del resto.
    if (years.length > 2 && years[0].fiscalDateEnding.slice(5) !== years[1].fiscalDateEnding.slice(5)) years = years.slice(1);
    const n = Math.min(5, years.length - 1);
    if (n >= 3) {
      const g = cagrPct(num(years[n].reportedEPS)!, num(years[0].reportedEPS)!, n);
      if (g !== null) {
        out.data.growthPct = g;
        out.sources.growthPct = `Alpha Vantage (crecimiento compuesto del BPA ${years[n].fiscalDateEnding.slice(0, 4)}→${years[0].fiscalDateEnding.slice(0, 4)})`;
      }
    }
  } catch (e) {
    partialFailure(e);
  }
  return out;
};

const FETCHERS: Partial<Record<QuoteProviderId, FundamentalsFetcher>> = { finnhub, alphavantage };
export const FUNDAMENTALS_PROVIDERS = Object.keys(FETCHERS) as QuoteProviderId[];

export function isFundamentalsFresh(f: Fundamentals | undefined): boolean {
  return !!f?.fetchedAt && Date.now() - Date.parse(f.fetchedAt) < FUNDAMENTALS_TTL_DAYS * 86_400_000;
}

const inFlight = new Map<string, Promise<Fundamentals | null>>();

/**
 * Obtiene los fundamentales de un ticker si no hay datos recientes (o si `force`).
 * Devuelve null si no hay ningún proveedor con fundamentales configurado.
 */
export function refreshFundamentals(ticker: string, opts: { force?: boolean; signal?: AbortSignal } = {}): Promise<Fundamentals | null> {
  const t = normTicker(ticker);
  const running = inFlight.get(t);
  if (running) return running;
  const job = doRefresh(t, opts).finally(() => inFlight.delete(t));
  inFlight.set(t, job);
  return job;
}

async function doRefresh(ticker: string, { force, signal }: { force?: boolean; signal?: AbortSignal }): Promise<Fundamentals | null> {
  const [settings, current, inst, quote] = await Promise.all([getSettings(), db.fundamentals.get(ticker), db.instruments.get(ticker), db.quotes.get(ticker)]);
  const providers = settings.providers
    .filter((c) => c.enabled && c.apiKey.trim() && FETCHERS[c.id])
    .sort((a, b) => Number(b.id === 'finnhub') - Number(a.id === 'finnhub'));
  // Errores guardados cuando Alpha Vantage se consultaba aunque Finnhub hubiera respondido: se
  // renuevan una vez. En los REITs no, porque ahí Alpha Vantage sí hace falta y gastaría su cupo.
  const err = current?.fetchError ?? '';
  const retry =
    providers[0]?.id === 'finnhub' &&
    err.includes('Alpha Vantage:') &&
    !err.includes('Finnhub:') &&
    !(current?.isReitOverride ?? current?.isReit) &&
    Object.values(current?.sources ?? {}).some((s) => s?.startsWith('Finnhub'));
  if (!force && !retry && isFundamentalsFresh(current)) return current!;
  if (!providers.length) return null;
  const symbol = inst?.quoteSymbol || ticker;
  const merged: Partial_ = { data: {}, sources: {} };
  const errors: string[] = [];
  const missingFfo = () => (current?.isReitOverride ?? merged.isReit ?? false) && merged.data.ffoPerShare === undefined;
  for (const c of providers) {
    if (Object.keys(merged.data).length && !missingFfo()) break;
    try {
      const p = PROVIDERS[c.id];
      if (c.id !== 'alphavantage') await acquireSlot(p, signal);
      const r = await FETCHERS[c.id]!(symbol, c.apiKey.trim(), { price: quote?.price, signal, skipGrowth: merged.data.growthPct !== undefined });
      errors.push(...(r.errors ?? []).map((m) => `${p.label}: ${m}`));
      for (const f of FIELDS) {
        if (merged.data[f] === undefined && r.data[f] !== undefined) {
          merged.data[f] = r.data[f];
          merged.sources[f] = r.sources[f];
        }
      }
      merged.quality = { ...r.quality, ...merged.quality };
      merged.currency ??= r.currency;
      // Alpha Vantage distingue REITs de otras inmobiliarias: su clasificación prevalece.
      if (r.isReit !== undefined && (merged.isReit === undefined || c.id === 'alphavantage')) {
        merged.isReit = r.isReit;
        merged.reitSource = r.reitSource;
      }
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
      errors.push(`${PROVIDERS[c.id].label}: ${(e as Error).message}`);
    }
  }
  const got = Object.keys(merged.data).length > 0;
  const incomplete = CORE.some((f) => merged.data[f] === undefined) || missingFfo();
  return saveFetchedFundamentals(ticker, {
    ...merged,
    error: got ? (errors.length && incomplete ? errors.join(' · ') : undefined) : errors.join(' · ') || 'Sin datos',
  });
}

/** Proveedor de los estados contables completos y llamadas que consume cada consulta. */
export const STATEMENTS_PROVIDER: QuoteProviderId = 'alphavantage';
export const STATEMENTS_CALLS = 3;

/**
 * Consulta los estados contables y calcula las métricas de calidad. Es a demanda porque consume
 * 3 de las 25 llamadas diarias del plan gratuito. `gapMs` separa las llamadas (máximo 1 por segundo).
 * Si falla una de las tres no se guarda nada: se conserva lo anterior.
 */
export async function refreshStatements(ticker: string, { gapMs = 1200, signal }: { gapMs?: number; signal?: AbortSignal } = {}): Promise<Fundamentals> {
  const t = normTicker(ticker);
  const [settings, inst] = await Promise.all([getSettings(), db.instruments.get(t)]);
  const key = settings.providers.find((c) => c.id === STATEMENTS_PROVIDER && c.enabled)?.apiKey.trim();
  if (!key) throw new Error('Configurá una API key de Alpha Vantage para obtener los estados contables.');
  const symbol = inst?.quoteSymbol || t;
  const call = async (fn: string) => {
    await acquireSlot(PROVIDERS[STATEMENTS_PROVIDER], signal);
    return avCall(fn, symbol, key, signal);
  };
  const gap = () => new Promise((r) => setTimeout(r, gapMs));
  const income = await call('INCOME_STATEMENT');
  await gap();
  const balance = await call('BALANCE_SHEET');
  await gap();
  const cashFlow = await call('CASH_FLOW');
  const data = qualityFromStatements({ income, balance, cashFlow });
  if (!Object.keys(data).length) throw new Error(`Alpha Vantage no tiene estados trimestrales suficientes para ${t}`);
  const reports = (balance.quarterlyReports as Record<string, unknown>[] | undefined) ?? [];
  const reported = reports[0]?.reportedCurrency;
  const quarter = reports.map((r) => String(r.fiscalDateEnding ?? '')).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().at(-1);
  return saveStatements(t, data, typeof reported === 'string' && reported !== 'None' ? reported.toUpperCase() : undefined, quarter);
}

/**
 * Fechas de presentación de resultados (Finnhub, 1 llamada, sin límite diario). Se reconsultan cada
 * 7 días, o cada día si la próxima ya pasó. Sin clave de Finnhub no hace nada.
 */
export async function refreshEarningsDates(ticker: string, { force, signal }: { force?: boolean; signal?: AbortSignal } = {}): Promise<void> {
  const t = normTicker(ticker);
  const [settings, inst, cur] = await Promise.all([getSettings(), db.instruments.get(t), db.fundamentals.get(t)]);
  const key = settings.providers.find((c) => c.id === 'finnhub' && c.enabled)?.apiKey.trim();
  if (!key) return;
  const e = cur?.earnings;
  const ttlDays = e?.next && e.next < todayISO() ? 1 : 7;
  if (!force && e && Date.now() - Date.parse(e.checkedAt) < ttlDays * 86_400_000) return;
  const symbol = inst?.quoteSymbol || t;
  const day = (offset: number) => toISODate(new Date(Date.now() + offset * 86_400_000));
  await acquireSlot(PROVIDERS.finnhub, signal);
  const { body } = await getJson(`https://finnhub.io/api/v1/calendar/earnings?from=${day(-30)}&to=${day(120)}&symbol=${enc(symbol)}${symbol.includes('.') ? '&international=true' : ''}&token=${enc(key)}`, signal);
  const rows = (body as { earningsCalendar?: unknown } | null)?.earningsCalendar;
  if (!Array.isArray(rows)) throw new ProviderError('Calendario de resultados no disponible', 'other');
  await saveEarningsDates(t, rows.map((r) => String((r as Record<string, unknown>)?.date ?? '')).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)));
}
