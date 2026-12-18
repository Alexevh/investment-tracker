import { D, toNum } from './money';
import { periodOf, yearOf } from './dates';
import { optionPremiumTotal } from './options';
import { toReporting, type FxTable } from './fx';
import type { Ledger } from './ledger';
import type { Currency, ID, ISODate, IncomeTotals, PeriodKey } from './types';

/**
 * Ingresos por inversiones (cash flow):
 * - DIVIDEND: importe neto recibido, en la fecha de pago.
 * - PREMIUM: prima bruta cobrada, en la fecha de apertura (es efectivo recibido aunque la operación siga abierta).
 * - OPTION_COST: recompras y comisiones de opciones (negativo), en su fecha.
 * Cada registro del ledger aporta una sola vez, por lo que no hay doble conteo.
 */
export type IncomeKind = 'DIVIDEND' | 'PREMIUM' | 'OPTION_COST';

export interface IncomeItem {
  date: ISODate;
  period: PeriodKey;
  year: number;
  accountId: ID;
  ticker: string;
  kind: IncomeKind;
  /** Con signo. */
  amount: number;
  currency: Currency;
  refId: ID;
}

export function incomeItems(ledger: Pick<Ledger, 'dividends' | 'options'>): IncomeItem[] {
  const out: IncomeItem[] = [];
  const push = (date: ISODate, accountId: ID, ticker: string, kind: IncomeKind, amount: number, currency: Currency, refId: ID) => {
    if (amount === 0) return;
    out.push({ date, period: periodOf(date), year: yearOf(date), accountId, ticker, kind, amount, currency, refId });
  };
  for (const d of ledger.dividends) push(d.payDate, d.accountId, d.ticker, 'DIVIDEND', d.netAmount, d.currency, d.id);
  for (const o of ledger.options) {
    push(o.openDate, o.accountId, o.underlying, 'PREMIUM', optionPremiumTotal(o), o.currency, o.id);
    if (o.openFees) push(o.openDate, o.accountId, o.underlying, 'OPTION_COST', -o.openFees, o.currency, o.id);
    if (o.status !== 'OPEN' && o.closeDate) {
      const cost = D(o.status === 'CLOSED' ? o.closePricePerShare ?? 0 : 0).times(o.multiplier).times(o.contracts).plus(o.closeFees ?? 0);
      if (!cost.isZero()) push(o.closeDate, o.accountId, o.underlying, 'OPTION_COST', toNum(cost.negated()), o.currency, o.id);
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export const emptyTotals = (): IncomeTotals => ({ dividends: 0, premiums: 0, buybacks: 0, net: 0 });

/** Suma ítems de UNA moneda (o ya convertidos) en totales. */
export function totalsOf(items: { kind: IncomeKind; amount: number }[]): IncomeTotals {
  let div = D(0);
  let prem = D(0);
  let cost = D(0);
  for (const i of items) {
    if (i.kind === 'DIVIDEND') div = div.plus(i.amount);
    else if (i.kind === 'PREMIUM') prem = prem.plus(i.amount);
    else cost = cost.minus(i.amount); // amount es negativo → costo positivo
  }
  return { dividends: toNum(div), premiums: toNum(prem), buybacks: toNum(cost), net: toNum(div.plus(prem).minus(cost)) };
}

/** Totales por moneda original. */
export function totalsByCurrency(items: IncomeItem[]): Record<Currency, IncomeTotals> {
  const groups = new Map<Currency, IncomeItem[]>();
  for (const i of items) groups.set(i.currency, [...(groups.get(i.currency) ?? []), i]);
  const out: Record<Currency, IncomeTotals> = {};
  for (const [c, list] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))) out[c] = totalsOf(list);
  return out;
}

/**
 * Totales convertidos a moneda de reporte con la tabla de cambio dada.
 * Las monedas sin tipo de cambio se excluyen y se informan en `missingFx`.
 */
export function totalsInReporting(items: IncomeItem[], fx: FxTable): { totals: IncomeTotals; missingFx: Currency[] } {
  const missing = new Set<Currency>();
  const converted: { kind: IncomeKind; amount: number }[] = [];
  for (const i of items) {
    const v = toReporting(i.amount, i.currency, fx);
    if (v === null) missing.add(i.currency);
    else converted.push({ kind: i.kind, amount: v });
  }
  return { totals: totalsOf(converted), missingFx: [...missing].sort() };
}

export interface IncomeFilter {
  accountIds?: Set<ID> | null;
  tickers?: Set<string> | null;
  kinds?: Set<IncomeKind> | null;
  from?: ISODate;
  to?: ISODate;
}

export function filterIncome(items: IncomeItem[], f: IncomeFilter): IncomeItem[] {
  return items.filter(
    (i) =>
      (!f.accountIds || f.accountIds.has(i.accountId)) &&
      (!f.tickers || f.tickers.has(i.ticker)) &&
      (!f.kinds || f.kinds.has(i.kind)) &&
      (!f.from || i.date >= f.from) &&
      (!f.to || i.date <= f.to),
  );
}

/** Agrupa por período (YYYY-MM) y moneda. */
export function monthlyByCurrency(items: IncomeItem[]): Map<PeriodKey, Record<Currency, IncomeTotals>> {
  const byPeriod = new Map<PeriodKey, IncomeItem[]>();
  for (const i of items) byPeriod.set(i.period, [...(byPeriod.get(i.period) ?? []), i]);
  const out = new Map<PeriodKey, Record<Currency, IncomeTotals>>();
  for (const p of [...byPeriod.keys()].sort()) out.set(p, totalsByCurrency(byPeriod.get(p)!));
  return out;
}

export const INCOME_KIND_LABEL: Record<IncomeKind, string> = {
  DIVIDEND: 'Dividendos',
  PREMIUM: 'Primas opciones',
  OPTION_COST: 'Recompras y comisiones',
};
