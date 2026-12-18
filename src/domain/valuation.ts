import { D, toNum } from './money';
import { cashBalances, computePositions, type Ledger, type PositionState } from './ledger';
import { toReporting, type FxTable } from './fx';
import type { Account, AllocationSlice, Broker, Currency, ID, ISODate, Instrument, Quote } from './types';

export interface ValuedPosition extends PositionState {
  name: string;
  accountName: string;
  brokerId: ID;
  brokerName: string;
  price: number | null;
  quote: Quote | null;
  /** En la moneda de la posición. Null si no hay cotización. */
  marketValue: number | null;
  unrealizedPnl: number | null;
  unrealizedPct: number | null;
  marketValueReporting: number | null;
  costBasisReporting: number | null;
  unrealizedPnlReporting: number | null;
  /** Peso sobre el valor total de las posiciones (moneda de reporte). */
  weightPct: number | null;
}

export interface AccountCash {
  accountId: ID;
  accountName: string;
  brokerId: ID;
  brokerName: string;
  baseCurrency: Currency;
  sortOrder?: number;
  cash: Record<Currency, number>;
  cashReporting: number | null;
}

/** Orden de cuentas: el elegido por el usuario y, a igualdad, broker y nombre. */
export function compareAccounts(
  x: { sortOrder?: number; brokerName: string; accountName: string },
  y: { sortOrder?: number; brokerName: string; accountName: string },
): number {
  const ox = x.sortOrder ?? Number.MAX_SAFE_INTEGER;
  const oy = y.sortOrder ?? Number.MAX_SAFE_INTEGER;
  return ox - oy || x.brokerName.localeCompare(y.brokerName) || x.accountName.localeCompare(y.accountName);
}

export interface PortfolioTotals {
  /** Valor de mercado de las posiciones; las posiciones sin cotización se valúan al costo (ver missingQuotes). */
  positionsValue: number;
  cash: number;
  totalValue: number;
  /** Capital invertido: costo de las posiciones abiertas. */
  invested: number;
  /** Ganancia no realizada (solo posiciones con cotización). */
  unrealizedPnl: number;
  unrealizedPct: number | null;
  /** Ganancia realizada histórica por ventas de acciones. */
  realizedPnl: number;
}

export interface PortfolioValuation {
  reportingCurrency: Currency;
  positions: ValuedPosition[];
  closedPositions: ValuedPosition[];
  accounts: AccountCash[];
  totals: PortfolioTotals;
  /** Tickers sin cotización (valuados al costo). */
  missingQuotes: string[];
  /** Monedas sin tipo de cambio (excluidas de los totales consolidados). */
  missingFx: Currency[];
}

export interface ValuationInput {
  ledger: Ledger;
  accounts: Account[];
  brokers: Broker[];
  instruments: Instrument[];
  quotes: Map<string, Quote> | Record<string, Quote>;
  fx: FxTable;
  asOf?: ISODate;
  /** Si se indica, solo se incluyen estas cuentas. */
  accountIds?: Set<ID> | null;
}

const getQuote = (quotes: ValuationInput['quotes'], t: string): Quote | null =>
  (quotes instanceof Map ? quotes.get(t) : quotes[t]) ?? null;

export function valuePortfolio(input: ValuationInput): PortfolioValuation {
  const { ledger, fx, asOf, accountIds } = input;
  const accById = new Map(input.accounts.map((a) => [a.id, a]));
  const brokerById = new Map(input.brokers.map((b) => [b.id, b]));
  const instByTicker = new Map(input.instruments.map((i) => [i.ticker, i]));
  const include = (accountId: ID) => !accountIds || accountIds.has(accountId);

  const missingQuotes = new Set<string>();
  const missingFx = new Set<Currency>();
  const conv = (amount: number, cur: Currency) => {
    const v = toReporting(amount, cur, fx);
    if (v === null) missingFx.add(cur);
    return v;
  };

  const all = computePositions(ledger.trades.filter((t) => include(t.accountId)), asOf);
  const valued: ValuedPosition[] = all.map((p) => {
    const acc = accById.get(p.accountId);
    const broker = acc ? brokerById.get(acc.brokerId) : undefined;
    const quote = getQuote(input.quotes, p.ticker);
    const price = quote?.price ?? null;
    const marketValue = price === null ? null : toNum(D(p.quantity).times(price));
    const unrealizedPnl = marketValue === null ? null : toNum(D(marketValue).minus(p.costBasis));
    return {
      ...p,
      name: instByTicker.get(p.ticker)?.name ?? p.ticker,
      accountName: acc?.name ?? '(cuenta eliminada)',
      brokerId: acc?.brokerId ?? '',
      brokerName: broker?.name ?? '',
      price,
      quote,
      marketValue,
      unrealizedPnl,
      unrealizedPct: unrealizedPnl === null || p.costBasis === 0 ? null : toNum(D(unrealizedPnl).div(p.costBasis).times(100), 6),
      marketValueReporting: null,
      costBasisReporting: null,
      unrealizedPnlReporting: null,
      weightPct: null,
    };
  });

  const open = valued.filter((p) => p.quantity > 0);
  const closed = valued.filter((p) => p.quantity === 0);

  let positionsValue = D(0);
  let invested = D(0);
  let unrealized = D(0);
  let realized = D(0);
  for (const p of valued) {
    const r = conv(p.realizedPnl, p.currency);
    if (r !== null) realized = realized.plus(r);
  }
  for (const p of open) {
    if (p.marketValue === null) missingQuotes.add(p.ticker);
    p.costBasisReporting = conv(p.costBasis, p.currency);
    // Sin cotización se valúa al costo para no distorsionar el total; queda señalado en missingQuotes.
    p.marketValueReporting = conv(p.marketValue ?? p.costBasis, p.currency);
    p.unrealizedPnlReporting = p.unrealizedPnl === null ? null : conv(p.unrealizedPnl, p.currency);
    if (p.costBasisReporting !== null) invested = invested.plus(p.costBasisReporting);
    if (p.marketValueReporting !== null) positionsValue = positionsValue.plus(p.marketValueReporting);
    if (p.unrealizedPnlReporting !== null) unrealized = unrealized.plus(p.unrealizedPnlReporting);
  }
  for (const p of open) {
    p.weightPct = p.marketValueReporting === null || positionsValue.isZero() ? null : toNum(D(p.marketValueReporting).div(positionsValue).times(100), 6);
  }

  const balances = cashBalances(
    {
      trades: ledger.trades.filter((t) => include(t.accountId)),
      cashMovements: ledger.cashMovements.filter((t) => include(t.accountId)),
      dividends: ledger.dividends.filter((t) => include(t.accountId)),
      options: ledger.options.filter((t) => include(t.accountId)),
    },
    asOf,
  );
  let cashTotal = D(0);
  const accounts: AccountCash[] = input.accounts
    .filter((a) => include(a.id))
    .map((a) => {
      const bag = balances.get(a.id);
      const cash = bag?.toRecord(true) ?? {};
      let rep: Decimal | null = D(0);
      for (const [cur, amt] of Object.entries(cash)) {
        const v = conv(amt, cur);
        if (v === null) rep = null;
        else {
          cashTotal = cashTotal.plus(v);
          if (rep) rep = rep.plus(v);
        }
      }
      return {
        accountId: a.id,
        accountName: a.name,
        brokerId: a.brokerId,
        brokerName: brokerById.get(a.brokerId)?.name ?? '',
        baseCurrency: a.baseCurrency,
        sortOrder: a.sortOrder,
        cash,
        cashReporting: rep === null ? null : toNum(rep),
      };
    });

  const totalValue = positionsValue.plus(cashTotal);
  // Rentabilidad sobre el costo de las posiciones que tienen cotización.
  const investedWithQuote = open.reduce((acc, p) => (p.marketValue !== null && p.costBasisReporting !== null ? acc.plus(p.costBasisReporting) : acc), D(0));

  return {
    reportingCurrency: fx.reporting,
    positions: open,
    closedPositions: closed,
    accounts,
    totals: {
      positionsValue: toNum(positionsValue),
      cash: toNum(cashTotal),
      totalValue: toNum(totalValue),
      invested: toNum(invested),
      unrealizedPnl: toNum(unrealized),
      unrealizedPct: investedWithQuote.isZero() ? null : toNum(unrealized.div(investedWithQuote).times(100), 6),
      realizedPnl: toNum(realized),
    },
    missingQuotes: [...missingQuotes].sort(),
    missingFx: [...missingFx].sort(),
  };
}

type Decimal = ReturnType<typeof D>;

/** Agrupa importes en porciones con porcentaje (para gráficos de distribución). */
/** @param sortByValue false conserva el orden de entrada (colores estables por categoría). */
export function toSlices(entries: { key: string; label: string; value: number }[], sortByValue = true): AllocationSlice[] {
  const merged = new Map<string, { key: string; label: string; value: Decimal }>();
  for (const e of entries) {
    const prev = merged.get(e.key);
    if (prev) prev.value = prev.value.plus(e.value);
    else merged.set(e.key, { key: e.key, label: e.label, value: D(e.value) });
  }
  const total = [...merged.values()].reduce((a, e) => a.plus(e.value), D(0));
  return [...merged.values()]
    .filter((e) => !e.value.isZero())
    .map((e) => ({ key: e.key, label: e.label, value: toNum(e.value), pct: total.isZero() ? 0 : toNum(e.value.div(total).times(100), 4) }))
    .sort((a, b) => (sortByValue ? b.value - a.value : 0));
}

export function allocationOf(v: PortfolioValuation) {
  return {
    byTicker: toSlices(v.positions.map((p) => ({ key: p.ticker, label: p.ticker, value: p.marketValueReporting ?? 0 }))),
    byAccount: toSlices([
      ...v.positions.map((p) => ({ key: p.accountId, label: `${p.brokerName} · ${p.accountName}`, value: p.marketValueReporting ?? 0 })),
      ...v.accounts.map((a) => ({ key: a.accountId, label: `${a.brokerName} · ${a.accountName}`, value: a.cashReporting ?? 0 })),
    ]),
    byBroker: toSlices([
      ...v.positions.map((p) => ({ key: p.brokerId, label: p.brokerName, value: p.marketValueReporting ?? 0 })),
      ...v.accounts.map((a) => ({ key: a.brokerId, label: a.brokerName, value: a.cashReporting ?? 0 })),
    ]),
    cashVsInvested: toSlices([
      { key: 'positions', label: 'Acciones', value: v.totals.positionsValue },
      { key: 'cash', label: 'Cash', value: Math.max(0, v.totals.cash) },
    ], false),
  };
}

export interface AccountGroup {
  accountId: ID;
  accountName: string;
  brokerName: string;
  sortOrder?: number;
  /** Posiciones de la cuenta; weightPct recalculado sobre el valor de las posiciones de ESA cuenta. */
  positions: ValuedPosition[];
  positionsValue: number;
  invested: number;
  unrealizedPnl: number;
  unrealizedPct: number | null;
  cash: Record<Currency, number>;
  cashReporting: number | null;
  /** Posiciones + cash, en moneda de reporte. */
  totalValue: number;
}

/** Agrupa la valuación por cuenta (orden: broker, cuenta). Incluye cuentas sin posiciones si tienen cash. */
export function groupByAccount(v: PortfolioValuation): AccountGroup[] {
  return v.accounts
    .map((a) => {
      const ps = v.positions.filter((p) => p.accountId === a.accountId);
      const mv = ps.reduce((acc, p) => acc.plus(p.marketValueReporting ?? 0), D(0));
      const cost = ps.reduce((acc, p) => acc.plus(p.costBasisReporting ?? 0), D(0));
      const unr = ps.reduce((acc, p) => acc.plus(p.unrealizedPnlReporting ?? 0), D(0));
      const costWithQuote = ps.reduce((acc, p) => (p.marketValue !== null && p.costBasisReporting !== null ? acc.plus(p.costBasisReporting) : acc), D(0));
      return {
        accountId: a.accountId,
        accountName: a.accountName,
        brokerName: a.brokerName,
        sortOrder: a.sortOrder,
        positions: ps.map((p) => ({
          ...p,
          weightPct: p.marketValueReporting === null || mv.isZero() ? null : toNum(D(p.marketValueReporting).div(mv).times(100), 6),
        })),
        positionsValue: toNum(mv),
        invested: toNum(cost),
        unrealizedPnl: toNum(unr),
        unrealizedPct: costWithQuote.isZero() ? null : toNum(unr.div(costWithQuote).times(100), 6),
        cash: a.cash,
        cashReporting: a.cashReporting,
        totalValue: toNum(mv.plus(a.cashReporting ?? 0)),
      };
    })
    .filter((g) => g.positions.length > 0 || Object.keys(g.cash).length > 0)
    .sort(compareAccounts);
}
