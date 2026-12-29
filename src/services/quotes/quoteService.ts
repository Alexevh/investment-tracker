import { db } from '../../db/db';
import { getSettings } from '../../db/repositories';
import { nowISO, todayISO } from '../../domain/dates';
import type { AppSettings, Quote, QuoteProviderId } from '../../domain/types';
import { useQuoteStatus } from '../../store/quoteStore';
import { PROVIDERS, ProviderError, type QuoteProvider } from './providers';
import { recordCall } from './quota';

/**
 * Servicio de cotizaciones:
 * - Caché en IndexedDB (no se vuelve a consultar dentro del TTL salvo actualización forzada).
 * - Limitador por proveedor (ventana deslizante de 60 s) para respetar el plan gratuito.
 * - Fallback: si un proveedor falla para un ticker, se intenta con el siguiente habilitado.
 * - Un proveedor con clave inválida o límite agotado queda en pausa y no bloquea la app.
 */

const callLog = new Map<QuoteProviderId, number[]>();
const cooldown = new Map<QuoteProviderId, { until: number; message: string }>();

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(new DOMException('Aborted', 'AbortError'));
    });
  });

/** Espera un turno del limitador del proveedor (compartido por cotizaciones y fundamentales). */
export async function acquireSlot(p: QuoteProvider, signal?: AbortSignal): Promise<void> {
  for (;;) {
    const now = Date.now();
    const log = (callLog.get(p.id) ?? []).filter((t) => now - t < 60_000);
    if (log.length < p.perMinute) {
      log.push(now);
      callLog.set(p.id, log);
      bumpDaily(p.id);
      return;
    }
    await sleep(60_000 - (now - log[0]) + 50, signal);
  }
}

/** Contador diario de llamadas por proveedor (preferencia local, solo informativa). */
function bumpDaily(id: QuoteProviderId) {
  const key = `quota:${id}:${todayISO()}`;
  localStorage.setItem(key, String(Number(localStorage.getItem(key) ?? 0) + 1));
  recordCall(id);
}
export const dailyCalls = (id: QuoteProviderId): number => Number(localStorage.getItem(`quota:${id}:${todayISO()}`) ?? 0);

function setProviderStatus(id: QuoteProviderId, ok: boolean, message?: string, until?: number) {
  const st = useQuoteStatus.getState();
  st.set({ providerStatus: { ...st.providerStatus, [id]: { ok, message, until } } });
}

/** Reinicia el registro del limitador (tests). */
export function resetRateLimiter() {
  callLog.clear();
}

/** Limpia pausas (p.ej. después de cambiar una API key). */
export function resetProviderCooldowns() {
  cooldown.clear();
  useQuoteStatus.getState().set({ providerStatus: {} });
}

function activeProviders(settings: AppSettings): QuoteProvider[] {
  const now = Date.now();
  return settings.providers
    .filter((c) => c.enabled && c.apiKey.trim())
    .filter((c) => (cooldown.get(c.id)?.until ?? 0) < now)
    .map((c) => PROVIDERS[c.id]);
}

export interface RefreshResult {
  updated: string[];
  skipped: string[];
  failed: { ticker: string; message: string }[];
  noProvider: boolean;
}

let queue: Promise<unknown> = Promise.resolve();

/**
 * Actualiza cotizaciones. Las llamadas se encolan (nunca corren en paralelo) y cada una
 * consulta solo los tickers sin cotización o con una más vieja que el intervalo configurado,
 * salvo `force` (alta de posición o botón manual).
 */
export function refreshQuotes(tickers: string[], opts: { force?: boolean; signal?: AbortSignal } = {}): Promise<RefreshResult> {
  const job = queue.catch(() => undefined).then(() => doRefresh([...new Set(tickers)].sort(), opts));
  queue = job;
  return job;
}

async function doRefresh(tickers: string[], { force, signal }: { force?: boolean; signal?: AbortSignal }): Promise<RefreshResult> {
  const status = useQuoteStatus.getState();
  const settings = await getSettings();
  const keys = Object.fromEntries(settings.providers.map((p) => [p.id, p.apiKey.trim()]));
  const result: RefreshResult = { updated: [], skipped: [], failed: [], noProvider: false };
  if (activeProviders(settings).length === 0) {
    result.noProvider = true;
    return result;
  }

  const [cached, instruments] = await Promise.all([db.quotes.bulkGet(tickers), db.instruments.bulkGet(tickers)]);
  const ttl = (settings.autoRefreshMinutes || 120) * 60_000;
  const prevErrors = useQuoteStatus.getState().errors;
  const todo = tickers.filter((t, i) => {
    const q = cached[i];
    const fresh = !!q && Date.now() - Date.parse(q.fetchedAt) < ttl;
    // Un ticker que falló hace poco no se reintenta automáticamente hasta el próximo intervalo.
    const failedRecently = !q && !!prevErrors[t] && Date.now() - Date.parse(prevErrors[t].at) < ttl;
    if ((fresh || failedRecently) && !force) result.skipped.push(t);
    return force || !(fresh || failedRecently);
  });
  if (todo.length === 0) return result;

  status.set({ refreshing: true, progress: { done: 0, total: todo.length } });
  const errors = { ...useQuoteStatus.getState().errors };
  try {
    for (const [n, ticker] of todo.entries()) {
      if (signal?.aborted) break;
      const inst = instruments[tickers.indexOf(ticker)];
      const symbol = inst?.quoteSymbol || ticker;
      let lastErr = 'Ningún proveedor disponible';
      let ok = false;
      for (const p of activeProviders(settings)) {
        try {
          await acquireSlot(p, signal);
          const pq = await p.fetchQuote(symbol, keys[p.id], signal);
          const q: Quote = {
            ticker,
            price: pq.price,
            currency: pq.currency ?? inst?.currency,
            previousClose: pq.previousClose,
            change: pq.change,
            changePct: pq.changePct,
            marketTime: pq.marketTime,
            fetchedAt: nowISO(),
            provider: p.id,
          };
          await db.quotes.put(q);
          setProviderStatus(p.id, true);
          delete errors[ticker];
          result.updated.push(ticker);
          ok = true;
          break;
        } catch (e) {
          if ((e as Error).name === 'AbortError') throw e;
          const err = e instanceof ProviderError ? e : new ProviderError(String(e), 'other');
          lastErr = `${p.label}: ${err.message}`;
          if (err.kind === 'auth') {
            cooldown.set(p.id, { until: Date.now() + 30 * 60_000, message: err.message });
            setProviderStatus(p.id, false, err.message, Date.now() + 30 * 60_000);
          } else if (err.kind === 'rate') {
            cooldown.set(p.id, { until: Date.now() + 2 * 60_000, message: err.message });
            setProviderStatus(p.id, false, err.message, Date.now() + 2 * 60_000);
          } else if (err.kind === 'network') {
            setProviderStatus(p.id, false, err.message);
          }
          // notfound / other / network: probar el siguiente proveedor.
        }
      }
      if (!ok) {
        errors[ticker] = { ticker, message: lastErr, at: nowISO() };
        result.failed.push({ ticker, message: lastErr });
      }
      useQuoteStatus.getState().set({ progress: { done: n + 1, total: todo.length }, errors: { ...errors } });
    }
  } finally {
    useQuoteStatus.getState().set({ refreshing: false, progress: null, lastRunAt: nowISO(), errors: { ...errors } });
  }
  return result;
}

/** ¿La cotización está desactualizada según la configuración? */
export function isStale(q: Quote | undefined | null, staleAfterMinutes: number): boolean {
  if (!q) return true;
  return Date.now() - Date.parse(q.fetchedAt) > staleAfterMinutes * 60_000;
}

/** Prueba una clave con un ticker conocido (desde Configuración). */
export async function testProvider(id: QuoteProviderId, apiKey: string, symbol = 'AAPL'): Promise<string> {
  const p = PROVIDERS[id];
  const q = await p.fetchQuote(symbol, apiKey.trim());
  bumpDaily(id);
  return `${symbol}: ${q.price}${q.currency ? ' ' + q.currency : ''}`;
}
