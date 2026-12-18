import Decimal from 'decimal.js';
import { CurrencyBag, D, toNum } from './money';
import type { CashMovement, Dividend, ID, ISODate, OptionTrade, Trade } from './types';
import { optionPremiumTotal } from './options';

/** Conjunto mínimo de registros a partir del cual se deriva todo el estado. */
export interface Ledger {
  trades: Trade[];
  cashMovements: CashMovement[];
  dividends: Dividend[];
  options: OptionTrade[];
}

export const positionKey = (accountId: ID, ticker: string): string => `${accountId}|${ticker}`;

export interface PositionState {
  key: string;
  accountId: ID;
  ticker: string;
  currency: string;
  quantity: number;
  /** Costo total de las acciones en cartera (incluye comisiones de compra). */
  costBasis: number;
  /** costBasis / quantity. 0 si no hay acciones. */
  avgCost: number;
  /** Ganancia realizada acumulada por ventas (costo promedio ponderado). */
  realizedPnl: number;
  firstDate: ISODate;
  lastDate: ISODate;
  tradeCount: number;
}

const byDateThenCreated = <T extends { createdAt: string }>(getDate: (x: T) => string) => (a: T, b: T) =>
  getDate(a).localeCompare(getDate(b)) || a.createdAt.localeCompare(b.createdAt);

export class LedgerError extends Error {}

/**
 * Deriva posiciones con el método de costo promedio ponderado.
 * - BUY: costo += cantidad × precio + comisiones.
 * - SELL: realizado += cantidad × precio − comisiones − costoMedio × cantidad; el costo medio no cambia.
 * Incluye posiciones cerradas (quantity = 0) para conservar su resultado realizado.
 * @param asOf fecha inclusiva; si se omite, se usan todos los trades.
 */
export function computePositions(trades: Trade[], asOf?: ISODate): PositionState[] {
  const sorted = trades.filter((t) => !asOf || t.date <= asOf).sort(byDateThenCreated<Trade>((t) => t.date));
  const acc = new Map<string, { st: PositionState; qty: Decimal; cost: Decimal; realized: Decimal }>();

  for (const t of sorted) {
    const key = positionKey(t.accountId, t.ticker);
    let e = acc.get(key);
    if (!e) {
      e = {
        st: {
          key,
          accountId: t.accountId,
          ticker: t.ticker,
          currency: t.currency,
          quantity: 0,
          costBasis: 0,
          avgCost: 0,
          realizedPnl: 0,
          firstDate: t.date,
          lastDate: t.date,
          tradeCount: 0,
        },
        qty: D(0),
        cost: D(0),
        realized: D(0),
      };
      acc.set(key, e);
    }
    e.st.tradeCount++;
    e.st.lastDate = t.date;
    if (t.side === 'BUY') {
      e.qty = e.qty.plus(t.quantity);
      e.cost = e.cost.plus(D(t.quantity).times(t.price)).plus(t.fees);
    } else {
      const sellQty = D(t.quantity);
      if (sellQty.greaterThan(e.qty)) {
        // Datos inconsistentes (p.ej. importados): no se inventan acciones; se vende lo disponible.
        console.warn(`Venta de ${t.quantity} ${t.ticker} supera la posición (${e.qty.toString()}) en ${t.date}`);
      }
      const q = Decimal.min(sellQty, e.qty);
      const avg = e.qty.isZero() ? D(0) : e.cost.div(e.qty);
      const costOut = avg.times(q);
      e.realized = e.realized.plus(D(q).times(t.price)).minus(t.fees).minus(costOut);
      e.qty = e.qty.minus(q);
      e.cost = e.qty.isZero() ? D(0) : e.cost.minus(costOut);
    }
  }

  return [...acc.values()].map(({ st, qty, cost, realized }) => ({
    ...st,
    quantity: toNum(qty),
    costBasis: toNum(cost),
    avgCost: qty.isZero() ? 0 : toNum(cost.div(qty)),
    realizedPnl: toNum(realized),
  }));
}

/** Cantidad disponible de un ticker en una cuenta a una fecha (para validar ventas/asignaciones). */
export function heldQuantity(trades: Trade[], accountId: ID, ticker: string, asOf?: ISODate, excludeTradeId?: ID): number {
  const pos = computePositions(
    trades.filter((t) => t.accountId === accountId && t.ticker === ticker && t.id !== excludeTradeId),
    asOf,
  );
  return pos[0]?.quantity ?? 0;
}

export type CashEventKind =
  | 'TRADE_BUY'
  | 'TRADE_SELL'
  | 'DEPOSIT'
  | 'WITHDRAWAL'
  | 'FEE'
  | 'INTEREST'
  | 'ADJUSTMENT'
  | 'DIVIDEND'
  | 'OPTION_PREMIUM'
  | 'OPTION_FEES'
  | 'OPTION_BUYBACK';

export interface CashEvent {
  accountId: ID;
  date: ISODate;
  currency: string;
  /** Con signo: positivo entra efectivo, negativo sale. */
  amount: number;
  kind: CashEventKind;
  refId: ID;
  description: string;
}

/** Todos los movimientos de efectivo implícitos en el ledger (operaciones, movimientos, opciones y los dividendos marcados para sumar al efectivo). Cada registro aporta una sola vez. */
export function cashEvents(ledger: Ledger): CashEvent[] {
  const out: CashEvent[] = [];
  for (const t of ledger.trades) {
    if (!t.affectsCash) continue;
    const gross = D(t.quantity).times(t.price);
    const amount = t.side === 'BUY' ? gross.plus(t.fees).negated() : gross.minus(t.fees);
    out.push({
      accountId: t.accountId,
      date: t.date,
      currency: t.currency,
      amount: toNum(amount),
      kind: t.side === 'BUY' ? 'TRADE_BUY' : 'TRADE_SELL',
      refId: t.id,
      description: `${t.side === 'BUY' ? 'Compra' : 'Venta'} ${t.quantity} ${t.ticker}`,
    });
  }
  for (const m of ledger.cashMovements) {
    const sign = m.type === 'WITHDRAWAL' || m.type === 'FEE' ? -1 : 1;
    const amount = m.type === 'ADJUSTMENT' ? m.amount : sign * Math.abs(m.amount);
    out.push({ accountId: m.accountId, date: m.date, currency: m.currency, amount, kind: m.type, refId: m.id, description: m.notes ?? m.type });
  }
  // Los dividendos solo mueven el efectivo si el usuario lo indicó (affectsCash): muchos se
  // reinvierten automáticamente en acciones. Siempre cuentan como ingreso (ver income.ts).
  for (const d of ledger.dividends) {
    if (!d.affectsCash) continue;
    out.push({
      accountId: d.accountId,
      date: d.payDate,
      currency: d.currency,
      amount: d.netAmount,
      kind: 'DIVIDEND',
      refId: d.id,
      description: `Dividendo ${d.ticker}`,
    });
  }
  for (const o of ledger.options) {
    out.push({
      accountId: o.accountId,
      date: o.openDate,
      currency: o.currency,
      amount: optionPremiumTotal(o),
      kind: 'OPTION_PREMIUM',
      refId: o.id,
      description: `Prima ${o.underlying} ${o.optionType} ${o.strike}`,
    });
    if (o.openFees) {
      out.push({ accountId: o.accountId, date: o.openDate, currency: o.currency, amount: -o.openFees, kind: 'OPTION_FEES', refId: o.id, description: `Comisión apertura ${o.underlying}` });
    }
    if (o.status !== 'OPEN' && o.closeDate) {
      const buyback = o.status === 'CLOSED' ? D(o.closePricePerShare ?? 0).times(o.multiplier).times(o.contracts) : D(0);
      if (!buyback.isZero()) {
        out.push({ accountId: o.accountId, date: o.closeDate, currency: o.currency, amount: toNum(buyback.negated()), kind: 'OPTION_BUYBACK', refId: o.id, description: `Recompra ${o.underlying} ${o.optionType} ${o.strike}` });
      }
      if (o.closeFees) {
        out.push({ accountId: o.accountId, date: o.closeDate, currency: o.currency, amount: -o.closeFees, kind: 'OPTION_FEES', refId: o.id, description: `Comisión cierre ${o.underlying}` });
      }
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Saldo de efectivo por cuenta y moneda a una fecha (inclusive). */
export function cashBalances(ledger: Ledger, asOf?: ISODate): Map<ID, CurrencyBag> {
  const out = new Map<ID, CurrencyBag>();
  for (const e of cashEvents(ledger)) {
    if (asOf && e.date > asOf) continue;
    let bag = out.get(e.accountId);
    if (!bag) out.set(e.accountId, (bag = new CurrencyBag()));
    bag.add(e.currency, e.amount);
  }
  return out;
}

/** Verifica que ninguna posición quede en negativo en ningún momento. Devuelve los errores encontrados. */
export function validateTradeSequences(trades: Trade[]): string[] {
  const errors: string[] = [];
  const groups = new Map<string, Trade[]>();
  for (const t of trades) groups.set(positionKey(t.accountId, t.ticker), [...(groups.get(positionKey(t.accountId, t.ticker)) ?? []), t]);
  for (const list of groups.values()) {
    let qty = D(0);
    const currencies = new Set(list.map((t) => t.currency));
    if (currencies.size > 1) errors.push(`${list[0].ticker} (cuenta ${list[0].accountId}) tiene operaciones en varias monedas: ${[...currencies].join(', ')}`);
    for (const t of list.sort(byDateThenCreated<Trade>((x) => x.date))) {
      qty = t.side === 'BUY' ? qty.plus(t.quantity) : qty.minus(t.quantity);
      if (qty.isNegative()) {
        errors.push(`${t.ticker} (cuenta ${t.accountId}) queda en negativo el ${t.date}`);
        break;
      }
    }
  }
  return errors;
}
