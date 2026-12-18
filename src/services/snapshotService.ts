import { db } from '../db/db';
import { getSettings, loadLedger } from '../db/repositories';
import { currentPeriod, nowISO, periodOf } from '../domain/dates';
import { buildFxTable, type FxTable } from '../domain/fx';
import { buildSnapshot, fxFromSnapshot, quotesFromSnapshot } from '../domain/snapshots';
import type { PeriodKey, Quote, Snapshot } from '../domain/types';

/**
 * Ciclo de vida de los snapshots mensuales:
 * - El mes en curso tiene un snapshot ABIERTO que se actualiza automáticamente con el estado actual.
 * - Cuando empieza un mes nuevo, el snapshot abierto del mes anterior se CIERRA: se recalcula con el
 *   ledger hasta el último día de ese mes y con las cotizaciones que tenía congeladas. Desde ahí es inmutable.
 * - Un snapshot cerrado solo cambia mediante una corrección explícita, que queda registrada.
 * - Los meses sin snapshot (la app no se abrió) pueden reconstruirse a pedido (source RECONSTRUCTED).
 */

async function loadContext() {
  const [ledger, accounts, brokers, instruments, quotes, fxRates, settings] = await Promise.all([
    loadLedger(),
    db.accounts.toArray(),
    db.brokers.toArray(),
    db.instruments.toArray(),
    db.quotes.toArray(),
    db.fxRates.toArray(),
    getSettings(),
  ]);
  return {
    ledger,
    accounts,
    brokers,
    instruments,
    quotes: new Map(quotes.map((q) => [q.ticker, q])),
    fx: buildFxTable(settings.reportingCurrency, fxRates),
  };
}
type Ctx = Awaited<ReturnType<typeof loadContext>>;

const hasData = (ctx: Ctx) => ctx.accounts.length > 0;

/** Comparación de contenido ignorando marcas de tiempo, para no reescribir si nada cambió. */
const fingerprint = (s: Snapshot) => JSON.stringify({ ...s, generatedAt: '' });

function mergeQuotes(primary: Map<string, Quote>, fallback: Map<string, Quote>): Map<string, Quote> {
  const out = new Map(fallback);
  for (const [k, v] of primary) out.set(k, v);
  return out;
}

function mergeFx(primary: FxTable, fallback: FxTable): FxTable {
  if (primary.reporting !== fallback.reporting) return primary;
  return { reporting: primary.reporting, rates: { ...fallback.rates, ...primary.rates } };
}

function closePast(ctx: Ctx, s: Snapshot): Snapshot {
  return buildSnapshot({
    period: s.id,
    status: 'CLOSED',
    source: s.source,
    ledger: ctx.ledger,
    accounts: ctx.accounts,
    brokers: ctx.brokers,
    instruments: ctx.instruments,
    // Precios y tipos de cambio congelados del mes; el cache actual solo cubre tickers que falten.
    quotes: mergeQuotes(quotesFromSnapshot(s), ctx.quotes),
    fx: mergeFx(fxFromSnapshot(s), ctx.fx),
    generatedAt: s.generatedAt,
    closedAt: nowISO(),
    corrections: s.corrections,
    notes: s.notes,
  });
}

let maintaining: Promise<void> | null = null;

/** Cierra snapshots de meses vencidos y actualiza el del mes en curso. Idempotente. */
export function maintainSnapshots(): Promise<void> {
  if (!maintaining) {
    maintaining = doMaintain().finally(() => {
      maintaining = null;
    });
  }
  return maintaining;
}

async function doMaintain(): Promise<void> {
  const ctx = await loadContext();
  const cur = currentPeriod();
  const open = await db.snapshots.where('status').equals('OPEN').toArray();
  for (const s of open) {
    if (s.id < cur) await db.snapshots.put(closePast(ctx, s));
  }
  if (!hasData(ctx)) return;
  const existing = await db.snapshots.get(cur);
  if (existing?.status === 'CLOSED') return;
  const next = buildSnapshot({
    period: cur,
    status: 'OPEN',
    source: existing?.source ?? 'AUTO',
    ...ctx,
    generatedAt: nowISO(),
    corrections: existing?.corrections,
    notes: existing?.notes,
  });
  if (!existing || fingerprint(existing) !== fingerprint(next)) await db.snapshots.put(next);
}

/** Genera/actualiza manualmente el snapshot del mes en curso con las cotizaciones actuales. */
export async function saveCurrentSnapshotNow(): Promise<Snapshot> {
  const ctx = await loadContext();
  const cur = currentPeriod();
  const existing = await db.snapshots.get(cur);
  if (existing?.status === 'CLOSED') throw new Error('El snapshot de este mes ya está cerrado. Usá "Corregir" si necesitás modificarlo.');
  const s = buildSnapshot({ period: cur, status: 'OPEN', source: 'MANUAL', ...ctx, generatedAt: nowISO(), corrections: existing?.corrections, notes: existing?.notes });
  await db.snapshots.put(s);
  return s;
}

/** Cierra manualmente un snapshot (generando el cierre con los datos actuales si es el mes en curso). */
export async function closeSnapshotNow(period: PeriodKey): Promise<Snapshot> {
  const ctx = await loadContext();
  const existing = await db.snapshots.get(period);
  if (existing?.status === 'CLOSED') throw new Error('El snapshot ya está cerrado');
  const s =
    existing && period < currentPeriod()
      ? closePast(ctx, existing)
      : buildSnapshot({ period, status: 'CLOSED', source: 'MANUAL', ...ctx, generatedAt: nowISO(), closedAt: nowISO(), corrections: existing?.corrections, notes: existing?.notes });
  await db.snapshots.put(s);
  return s;
}

/**
 * Reconstruye un mes pasado sin snapshot: la composición sale del ledger al cierre del mes (exacta),
 * pero los precios son los del caché actual (NO históricos). Queda marcado como RECONSTRUCTED.
 */
export async function reconstructSnapshot(period: PeriodKey): Promise<Snapshot> {
  if (period >= currentPeriod()) throw new Error('Solo se pueden reconstruir meses pasados');
  if (await db.snapshots.get(period)) throw new Error('Ese mes ya tiene snapshot');
  const ctx = await loadContext();
  const now = nowISO();
  const s = buildSnapshot({
    period,
    status: 'CLOSED',
    source: 'RECONSTRUCTED',
    ...ctx,
    generatedAt: now,
    closedAt: now,
    corrections: [{ at: now, reason: 'Reconstrucción', description: 'Composición calculada desde el ledger al cierre del mes. Precios y tipos de cambio NO históricos: son los vigentes al momento de reconstruir.' }],
  });
  await db.snapshots.put(s);
  return s;
}

/**
 * Corrección explícita de un snapshot cerrado. Recalcula la composición con el ledger actual
 * (por si se cargaron operaciones con fecha de ese mes después del cierre) y aplica precios corregidos.
 * Conserva las cotizaciones congeladas para los tickers no corregidos. Queda registrada.
 */
export async function correctSnapshot(period: PeriodKey, reason: string, priceOverrides: Record<string, number> = {}): Promise<Snapshot> {
  if (!reason.trim()) throw new Error('Indicá el motivo de la corrección');
  const s = await db.snapshots.get(period);
  if (!s) throw new Error('Snapshot inexistente');
  const ctx = await loadContext();
  const frozen = mergeQuotes(quotesFromSnapshot(s), ctx.quotes);
  const now = nowISO();
  for (const [ticker, price] of Object.entries(priceOverrides)) {
    if (!(price > 0)) continue;
    frozen.set(ticker, { ticker, price, fetchedAt: now, marketTime: now, provider: 'manual', manual: true });
  }
  const changes = Object.entries(priceOverrides)
    .filter(([, p]) => p > 0)
    .map(([t, p]) => `${t}=${p}`);
  const next = buildSnapshot({
    period,
    status: s.status,
    source: s.source,
    ledger: ctx.ledger,
    accounts: ctx.accounts,
    brokers: ctx.brokers,
    instruments: ctx.instruments,
    quotes: frozen,
    fx: mergeFx(fxFromSnapshot(s), ctx.fx),
    generatedAt: s.generatedAt,
    closedAt: s.closedAt,
    notes: s.notes,
    corrections: [
      ...s.corrections,
      { at: now, reason: reason.trim(), description: `Recalculado con el ledger vigente${changes.length ? `; precios corregidos: ${changes.join(', ')}` : ''}. Total anterior: ${s.totals.totalValue}` },
    ],
  });
  await db.snapshots.put(next);
  return next;
}

export async function deleteSnapshot(period: PeriodKey): Promise<void> {
  await db.snapshots.delete(period);
}

/** Primer mes con datos en el ledger (para detectar meses sin snapshot). */
export async function firstLedgerPeriod(): Promise<PeriodKey | null> {
  const l = await loadLedger();
  const dates = [...l.trades.map((t) => t.date), ...l.cashMovements.map((m) => m.date), ...l.dividends.map((d) => d.payDate), ...l.options.map((o) => o.openDate)].sort();
  return dates.length ? periodOf(dates[0]) : null;
}
