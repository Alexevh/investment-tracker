import { sum } from './money';
import { parsePeriod, periodEnd, periodStart } from './dates';
import { filterIncome, incomeItems, totalsByCurrency, totalsInReporting } from './income';
import { allocationOf, valuePortfolio } from './valuation';
import type { FxTable } from './fx';
import type { Ledger } from './ledger';
import type { Account, Broker, ISODateTime, Instrument, PeriodKey, Quote, Snapshot, SnapshotSource, SnapshotStatus } from './types';

export interface SnapshotBuildInput {
  period: PeriodKey;
  status: SnapshotStatus;
  source: SnapshotSource;
  ledger: Ledger;
  accounts: Account[];
  brokers: Broker[];
  instruments: Instrument[];
  /** Cotizaciones a utilizar (las vigentes al momento de generar o las ya congeladas en el snapshot). */
  quotes: Map<string, Quote>;
  fx: FxTable;
  generatedAt: ISODateTime;
  closedAt?: ISODateTime;
  corrections?: Snapshot['corrections'];
  notes?: string;
}

/**
 * Construye la fotografía del portfolio al cierre del período.
 * El ledger se evalúa hasta el último día del mes inclusive, de modo que la composición
 * (cantidades, precios medios, efectivo) es exacta aunque el snapshot se genere más tarde.
 */
export function buildSnapshot(input: SnapshotBuildInput): Snapshot {
  const end = periodEnd(input.period);
  const { year, month } = parsePeriod(input.period);
  const valuation = valuePortfolio({
    ledger: input.ledger,
    accounts: input.accounts,
    brokers: input.brokers,
    instruments: input.instruments,
    quotes: input.quotes,
    fx: input.fx,
    asOf: end,
  });

  const items = incomeItems(input.ledger);
  const monthItems = filterIncome(items, { from: periodStart(input.period), to: end });
  const ytdItems = filterIncome(items, { from: `${year}-01-01`, to: end });
  const cumItems = filterIncome(items, { to: end });
  const m = totalsInReporting(monthItems, input.fx);
  const y = totalsInReporting(ytdItems, input.fx);
  const c = totalsInReporting(cumItems, input.fx);
  const missingFx = new Set([...valuation.missingFx, ...m.missingFx, ...y.missingFx, ...c.missingFx]);
  const alloc = allocationOf(valuation);

  const usedCurrencies = new Set<string>([
    ...valuation.positions.map((p) => p.currency),
    ...valuation.accounts.flatMap((a) => Object.keys(a.cash)),
    ...cumItems.map((i) => i.currency),
  ]);
  const fxRates: Snapshot['fxRates'] = {};
  for (const cur of usedCurrencies) if (input.fx.rates[cur]) fxRates[cur] = { ...input.fx.rates[cur] };

  return {
    id: input.period,
    year,
    month,
    status: input.status,
    source: input.source,
    periodEnd: end,
    generatedAt: input.generatedAt,
    closedAt: input.closedAt,
    reportingCurrency: input.fx.reporting,
    fxRates,
    accounts: valuation.accounts.map((a) => ({
      accountId: a.accountId,
      accountName: a.accountName,
      brokerId: a.brokerId,
      brokerName: a.brokerName,
      baseCurrency: a.baseCurrency,
      cash: a.cash,
      cashReporting: a.cashReporting,
    })),
    positions: valuation.positions.map((p) => ({
      accountId: p.accountId,
      ticker: p.ticker,
      name: p.name,
      quantity: p.quantity,
      avgCost: p.avgCost,
      costBasis: p.costBasis,
      currency: p.currency,
      price: p.price,
      priceAsOf: p.quote?.marketTime ?? p.quote?.fetchedAt ?? null,
      priceSource: p.quote ? (p.quote.manual ? 'manual' : p.quote.provider) : null,
      marketValue: p.marketValue,
      marketValueReporting: p.marketValueReporting,
      costBasisReporting: p.costBasisReporting,
    })),
    totals: {
      positionsValue: valuation.totals.positionsValue,
      cash: valuation.totals.cash,
      totalValue: valuation.totals.totalValue,
      invested: valuation.totals.invested,
      unrealizedPnl: valuation.totals.unrealizedPnl,
      missingQuotes: valuation.missingQuotes,
      missingFx: [...missingFx].sort(),
    },
    income: {
      month: m.totals,
      ytd: y.totals,
      cumulative: c.totals,
      monthByCurrency: totalsByCurrency(monthItems),
    },
    allocation: { byTicker: alloc.byTicker, byAccount: alloc.byAccount, cashVsInvested: alloc.cashVsInvested },
    corrections: input.corrections ?? [],
    notes: input.notes,
  };
}

/** Cotizaciones congeladas en un snapshot, para recalcularlo sin cambiar los precios históricos. */
export function quotesFromSnapshot(s: Snapshot): Map<string, Quote> {
  const out = new Map<string, Quote>();
  for (const p of s.positions) {
    if (p.price === null || out.has(p.ticker)) continue;
    out.set(p.ticker, {
      ticker: p.ticker,
      price: p.price,
      currency: p.currency,
      marketTime: p.priceAsOf ?? undefined,
      fetchedAt: p.priceAsOf ?? s.generatedAt,
      provider: p.priceSource ?? 'snapshot',
      manual: p.priceSource === 'manual',
    });
  }
  return out;
}

/** Tabla de cambio congelada en un snapshot. */
export function fxFromSnapshot(s: Snapshot): FxTable {
  return { reporting: s.reportingCurrency, rates: { ...s.fxRates } };
}

/** Valor de un snapshot restringido a un conjunto de cuentas (a partir de su detalle congelado). */
export function snapshotValueFor(s: Snapshot, accountIds: Set<string>): number {
  return sum([
    ...s.positions.filter((p) => accountIds.has(p.accountId)).map((p) => p.marketValueReporting ?? p.costBasisReporting ?? 0),
    ...s.accounts.filter((a) => accountIds.has(a.accountId)).map((a) => a.cashReporting ?? 0),
  ]);
}
