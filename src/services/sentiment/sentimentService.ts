import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { getSettings } from '../../db/repositories';
import { lastClosedSession } from '../../domain/marketHours';
import { priceSignals, volatilitySignal, type DailyClose, type SentimentSignals } from '../../domain/sentiment';
import { ProviderError, PROVIDERS, getJson, num } from '../quotes/providers';
import { acquireSlot } from '../quotes/quoteService';

/**
 * Datos del widget de sentimiento:
 * - VIX: archivo público del repositorio datasets/finance-vix (sin clave; lo mantienen terceros, con ~1 día de atraso).
 * - S&P 500 (SPY), bonos del Tesoro (IEF) y de alto rendimiento (HYG): Twelve Data con la clave del usuario, 3 créditos.
 * Se consulta solo si falta la última rueda cerrada, y se guardan las señales ya calculadas (localStorage).
 */
const VIX_URL = 'https://raw.githubusercontent.com/datasets/finance-vix/main/data/vix-daily.csv';
/** Un año de comparación + 125 días del promedio móvil, con margen. */
const DAYS = 400;
/** Espera antes de volver a pedir un dato que todavía no se publicó, y después de un error. */
const RECHECK_MS = 6 * 3600_000;
const RETRY_MS = 30 * 60_000;

type Source = 'vix' | 'prices';

interface SentimentState {
  signals: SentimentSignals;
  checkedAt: Partial<Record<Source, number>>;
  errors: Partial<Record<Source, string>>;
}

export const useSentiment = create<SentimentState>()(
  persist((): SentimentState => ({ signals: {}, checkedAt: {}, errors: {} }), {
    name: 'market-sentiment',
    partialize: (s) => ({ signals: s.signals, checkedAt: s.checkedAt }) as SentimentState,
  }),
);

export function parseVixCsv(csv: string): DailyClose[] {
  const [header, ...lines] = csv.trim().split(/\r?\n/);
  const cols = header.toUpperCase().split(',');
  const [d, c] = [cols.indexOf('DATE'), cols.indexOf('CLOSE')];
  if (d < 0 || c < 0) throw new Error('El archivo del VIX cambió de formato');
  return lines
    .slice(-DAYS)
    .map((l) => l.split(','))
    .map((x) => ({ date: x[d], close: Number(x[c]) }))
    .filter((p) => /^\d{4}-\d{2}-\d{2}$/.test(p.date) && p.close > 0);
}

async function fetchVix(): Promise<DailyClose[]> {
  const res = await fetch(VIX_URL, { referrerPolicy: 'no-referrer', credentials: 'omit' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseVixCsv(await res.text());
}

async function fetchCloses(symbol: string, key: string, until: string): Promise<DailyClose[]> {
  await acquireSlot(PROVIDERS.twelvedata);
  const { body } = await getJson(`https://api.twelvedata.com/time_series?symbol=${symbol}&interval=1day&outputsize=${DAYS}&apikey=${encodeURIComponent(key)}`);
  const b = body as { status?: string; code?: number; message?: string; values?: { datetime: string; close: string }[] };
  if (b?.status === 'error' || !Array.isArray(b?.values)) throw new ProviderError(b?.message ?? `Sin datos de ${symbol}`, b?.code === 401 ? 'auth' : b?.code === 429 ? 'rate' : 'other');
  return b.values
    .map((v) => ({ date: v.datetime.slice(0, 10), close: num(v.close) ?? 0 }))
    // Durante la rueda el último dato es parcial: se usan solo días cerrados.
    .filter((p) => p.close > 0 && p.date <= until)
    .reverse();
}

/** Errores de la sesión. Los de precios dependen de la clave: al cambiarla se reintenta enseguida. */
const failed = new Map<string, number>();
let running: Promise<void> | null = null;

/** Actualiza las señales atrasadas. Las llamadas simultáneas comparten la misma consulta. */
export function refreshSentiment(now = new Date()): Promise<void> {
  running ??= doRefresh(now).finally(() => (running = null));
  return running;
}

async function doRefresh(now: Date) {
  const last = lastClosedSession(now);
  const t = now.getTime();
  const provider = (await getSettings()).providers.find((p) => p.id === 'twelvedata');
  const key = provider?.enabled ? provider.apiKey.trim() : '';

  const update = async (source: Source, date: string | undefined, failKey: string, load: () => Promise<SentimentSignals>) => {
    const st = useSentiment.getState();
    if (date && date >= last) return;
    if (t - (st.checkedAt[source] ?? 0) < RECHECK_MS || t - (failed.get(failKey) ?? 0) < RETRY_MS) return;
    try {
      const signals = await load();
      if (!Object.keys(signals).length) throw new Error('Datos insuficientes');
      failed.delete(failKey);
      useSentiment.setState((s) => ({ signals: { ...s.signals, ...signals }, checkedAt: { ...s.checkedAt, [source]: t }, errors: { ...s.errors, [source]: undefined } }));
    } catch (e) {
      failed.set(failKey, t);
      useSentiment.setState((s) => ({ errors: { ...s.errors, [source]: (e as Error).message } }));
    }
  };

  const { signals } = useSentiment.getState();
  await Promise.all([
    update('vix', signals.volatility?.date, 'vix', async () => {
      const volatility = volatilitySignal(await fetchVix());
      return volatility ? { volatility } : {};
    }),
    key
      ? update('prices', signals.momentum?.date, `prices:${key}`, async () => {
          const [stocks, treasuries, highYield] = await Promise.all(['SPY', 'IEF', 'HYG'].map((s) => fetchCloses(s, key, last)));
          return priceSignals({ stocks, treasuries, highYield });
        })
      : undefined,
  ]);
}
