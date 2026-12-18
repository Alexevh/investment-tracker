import { db } from '../../db/db';
import { getSettings, normTicker, saveFetchedFundamentals } from '../../db/repositories';
import { cagrPct } from '../../domain/intrinsic';
import type { Fundamentals, FundamentalsData, FundamentalsField, QuoteProviderId } from '../../domain/types';
import { PROVIDERS, ProviderError, getJson, num } from '../quotes/providers';
import { acquireSlot } from '../quotes/quoteService';

/**
 * Datos fundamentales para el análisis de valor intrínseco. Igual que las cotizaciones,
 * se consultan directo desde el navegador con la API key del usuario (solo se envía el ticker).
 * Se combinan proveedores: el primero que informa un dato gana y los siguientes completan lo que falte.
 * Los fundamentales cambian con cada balance trimestral: se reconsultan como máximo cada 7 días.
 */

export const FUNDAMENTALS_TTL_DAYS = 7;
const FIELDS: FundamentalsField[] = ['eps', 'bookValuePerShare', 'fcfPerShare', 'growthPct', 'dividendPerShare', 'ffoPerShare'];
/** Campos que buscamos siempre; el FFO solo hace falta si la empresa es un REIT. */
const CORE: FundamentalsField[] = ['eps', 'bookValuePerShare', 'fcfPerShare', 'growthPct', 'dividendPerShare'];

interface Partial_ {
  data: FundamentalsData;
  sources: Partial<Record<FundamentalsField, string>>;
  currency?: string;
  /** Clasificación como REIT según el proveedor (undefined si no la informa). */
  isReit?: boolean;
  reitSource?: string;
}

type FundamentalsFetcher = (symbol: string, key: string, ctx: { price?: number; signal?: AbortSignal }) => Promise<Partial_>;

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

const alphavantage: FundamentalsFetcher = async (symbol, key, { signal }) => {
  const p = PROVIDERS.alphavantage;
  const out: Partial_ = { data: {}, sources: {} };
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
    if ((e as ProviderError).kind !== 'notfound') throw e;
  }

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
    if ((e as ProviderError).kind !== 'notfound') throw e;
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
  if (!force && isFundamentalsFresh(current)) return current!;
  const providers = settings.providers.filter((c) => c.enabled && c.apiKey.trim() && FETCHERS[c.id]);
  if (!providers.length) return null;
  const symbol = inst?.quoteSymbol || ticker;
  const merged: Partial_ = { data: {}, sources: {} };
  const errors: string[] = [];
  for (const c of providers) {
    const complete = (m: Partial_) => CORE.every((f) => m.data[f] !== undefined) && m.isReit !== undefined && (!m.isReit || m.data.ffoPerShare !== undefined);
    if (complete(merged)) break;
    try {
      const p = PROVIDERS[c.id];
      if (c.id !== 'alphavantage') await acquireSlot(p, signal);
      const r = await FETCHERS[c.id]!(symbol, c.apiKey.trim(), { price: quote?.price, signal });
      for (const f of FIELDS) {
        if (merged.data[f] === undefined && r.data[f] !== undefined) {
          merged.data[f] = r.data[f];
          merged.sources[f] = r.sources[f];
        }
      }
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
  return saveFetchedFundamentals(ticker, {
    ...merged,
    error: got ? (errors.length && CORE.some((f) => merged.data[f] === undefined) ? errors.join(' · ') : undefined) : errors.join(' · ') || 'Sin datos',
  });
}
