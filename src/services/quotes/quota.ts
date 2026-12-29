import type { QuoteProviderId } from '../../domain/types';
import { PROVIDERS, type QuoteProvider } from './providers';

/**
 * Cupo diario de cada proveedor, según las llamadas hechas desde este navegador.
 * Se guarda la hora de cada llamada porque no todos los proveedores publican cuándo reinician:
 * - utc-day: el cupo vuelve entero a la medianoche UTC (documentado por el proveedor).
 * - rolling-24h: sin horario publicado. Cada llamada se da por liberada 24 h después; es el caso
 *   más conservador, así que el cupo real puede volver antes pero no después.
 */
const DAY_MS = 86_400_000;
const storageKey = (id: QuoteProviderId) => `calls:${id}`;

export interface QuotaStatus {
  used: number;
  limit: number;
  remaining: number;
  /** Momento en que vuelve a haber más cupo (null si no se usó nada). */
  nextResetAt: number | null;
  /** Momento en que el cupo está completo otra vez (null si no se usó nada). */
  fullResetAt: number | null;
  /** true si el horario lo publica el proveedor; false si es el máximo estimado. */
  exact: boolean;
}

/** Calcula el cupo a partir de las horas de las llamadas. Devuelve null si el proveedor no tiene límite diario. */
export function quotaStatus(p: Pick<QuoteProvider, 'perDay' | 'dailyReset'>, calls: number[], now: number): QuotaStatus | null {
  if (p.perDay === null) return null;
  const limit = p.perDay;
  const exact = p.dailyReset === 'utc-day';
  const dayStart = Math.floor(now / DAY_MS) * DAY_MS;
  const active = calls.filter((t) => (exact ? t >= dayStart : now - t < DAY_MS)).sort((a, b) => a - b);
  const used = active.length;
  const base = { used, limit, remaining: Math.max(0, limit - used), exact };
  if (!used) return { ...base, nextResetAt: null, fullResetAt: null };
  if (exact) return { ...base, nextResetAt: dayStart + DAY_MS, fullResetAt: dayStart + DAY_MS };
  // Si se superó el límite, recién hay cupo cuando vence el excedente.
  return { ...base, nextResetAt: active[Math.max(0, used - limit)] + DAY_MS, fullResetAt: active[used - 1] + DAY_MS };
}

function readCalls(id: QuoteProviderId): number[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(storageKey(id)) ?? '[]');
    return Array.isArray(v) ? v.filter((t): t is number => typeof t === 'number') : [];
  } catch {
    return [];
  }
}

/** Registra una llamada (solo proveedores con límite diario). */
export function recordCall(id: QuoteProviderId, now = Date.now()): void {
  if (PROVIDERS[id].perDay === null) return;
  const calls = readCalls(id).filter((t) => now - t < DAY_MS);
  localStorage.setItem(storageKey(id), JSON.stringify([...calls, now]));
}

export const providerQuota = (id: QuoteProviderId, now = Date.now()): QuotaStatus | null => quotaStatus(PROVIDERS[id], readCalls(id), now);
