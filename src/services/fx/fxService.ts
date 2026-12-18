import { db } from '../../db/db';
import { nowISO } from '../../domain/dates';
import type { Currency, FxRate } from '../../domain/types';
import { useQuoteStatus } from '../../store/quoteStore';

/**
 * Tipos de cambio vía Frankfurter (datos de referencia del BCE y otros bancos centrales).
 * No requiere API key y permite CORS. Se publican una vez por día hábil, por lo que se
 * cachean y solo se consultan si el dato tiene más de 6 horas.
 * Las monedas no cubiertas (p.ej. ARS/UYU) se cargan manualmente en Configuración.
 */
const SOURCE = 'Frankfurter/BCE';
const MAX_AGE_MS = 6 * 3600_000;

export async function refreshFx(reporting: Currency, needed: Currency[], force = false): Promise<{ updated: Currency[]; missing: Currency[] }> {
  const wanted = [...new Set(needed.filter((c) => c && c !== reporting))].sort();
  if (wanted.length === 0) return { updated: [], missing: [] };
  const existing = await db.fxRates.where('base').equals(reporting).toArray();
  const byQuote = new Map(existing.map((r) => [r.quote, r]));
  const stale = wanted.filter((c) => {
    const r = byQuote.get(c);
    return force || !r || (!r.manual && Date.now() - Date.parse(r.fetchedAt) > MAX_AGE_MS);
  });
  if (stale.length === 0) return { updated: [], missing: wanted.filter((c) => !byQuote.has(c)) };

  try {
    const res = await fetch(`https://api.frankfurter.dev/v1/latest?base=${encodeURIComponent(reporting)}`, { referrerPolicy: 'no-referrer', credentials: 'omit' });
    if (!res.ok) throw new Error(`Frankfurter HTTP ${res.status} (¿moneda ${reporting} no soportada?)`);
    const body = (await res.json()) as { date: string; rates: Record<string, number> };
    const rows: FxRate[] = [];
    for (const c of stale) {
      const rate = body.rates?.[c];
      if (!rate) continue;
      if (byQuote.get(c)?.manual) continue; // no pisar un tipo manual
      rows.push({ pair: `${reporting}/${c}`, base: reporting, quote: c, rate, date: body.date, fetchedAt: nowISO(), source: SOURCE });
    }
    await db.fxRates.bulkPut(rows);
    useQuoteStatus.getState().set({ fxError: null });
    const have = new Set([...existing.map((r) => r.quote), ...rows.map((r) => r.quote)]);
    return { updated: rows.map((r) => r.quote), missing: wanted.filter((c) => !have.has(c)) };
  } catch (e) {
    useQuoteStatus.getState().set({ fxError: (e as Error).message });
    return { updated: [], missing: wanted.filter((c) => !byQuote.has(c)) };
  }
}

export async function setManualFx(reporting: Currency, quote: Currency, rate: number): Promise<void> {
  if (!(rate > 0)) throw new Error('El tipo de cambio debe ser mayor que 0');
  const q = quote.trim().toUpperCase();
  await db.fxRates.put({ pair: `${reporting}/${q}`, base: reporting, quote: q, rate, date: nowISO().slice(0, 10), fetchedAt: nowISO(), source: 'manual', manual: true });
}

export const deleteFx = (pair: string) => db.fxRates.delete(pair);
