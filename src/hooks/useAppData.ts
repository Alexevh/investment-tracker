import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { mergeSettings } from '../db/repositories';
import { buildFxTable, type FxTable } from '../domain/fx';
import { valuePortfolio, type PortfolioValuation } from '../domain/valuation';
import type { Ledger } from '../domain/ledger';
import type { Account, AppSettings, Broker, Fundamentals, FxRate, ID, Instrument, Quote, Snapshot, WatchItem } from '../domain/types';
import { useUiStore } from '../store/uiStore';

export interface AppData {
  brokers: Broker[];
  accounts: Account[];
  instruments: Instrument[];
  ledger: Ledger;
  watchlist: WatchItem[];
  fundamentals: Map<string, Fundamentals>;
  quotes: Map<string, Quote>;
  fxRates: FxRate[];
  snapshots: Snapshot[];
  settings: AppSettings;
  fx: FxTable;
}

/** Todos los datos locales, reactivos a cualquier cambio en IndexedDB. */
export function useAppData(): AppData | undefined {
  return useLiveQuery(async () => {
    const [brokers, accounts, instruments, trades, cashMovements, dividends, options, watchlist, quotes, fxRates, snapshots, settingsRow, fundamentals] = await Promise.all([
      db.brokers.orderBy('name').toArray(),
      db.accounts.orderBy('name').toArray(),
      db.instruments.toArray(),
      db.trades.toArray(),
      db.cashMovements.toArray(),
      db.dividends.toArray(),
      db.options.toArray(),
      db.watchlist.toArray(),
      db.quotes.toArray(),
      db.fxRates.toArray(),
      db.snapshots.orderBy('id').toArray(),
      db.settings.get('app'),
      db.fundamentals.toArray(),
    ]);
    const settings = mergeSettings(settingsRow?.value);
    return {
      brokers,
      accounts,
      instruments,
      ledger: { trades, cashMovements, dividends, options },
      watchlist,
      fundamentals: new Map(fundamentals.map((f) => [f.ticker, f])),
      quotes: new Map(quotes.map((q) => [q.ticker, q])),
      fxRates,
      snapshots,
      settings,
      fx: buildFxTable(settings.reportingCurrency, fxRates),
    };
  }, []);
}

/** Conjunto de cuentas que pasa el filtro global (broker / cuenta). null = todas. */
export function useAccountFilter(data: AppData | undefined): Set<ID> | null {
  const { brokerId, accountId } = useUiStore();
  return useMemo(() => {
    if (!data || (!brokerId && !accountId)) return null;
    return new Set(data.accounts.filter((a) => (!brokerId || a.brokerId === brokerId) && (!accountId || a.id === accountId)).map((a) => a.id));
  }, [data, brokerId, accountId]);
}

export function useValuation(data: AppData | undefined, accountIds: Set<ID> | null): PortfolioValuation | undefined {
  return useMemo(
    () =>
      data &&
      valuePortfolio({
        ledger: data.ledger,
        accounts: data.accounts,
        brokers: data.brokers,
        instruments: data.instruments,
        quotes: data.quotes,
        fx: data.fx,
        accountIds,
      }),
    [data, accountIds],
  );
}

/** Tickers cuya cotización hay que mantener: posiciones abiertas, watchlist y subyacentes de opciones abiertas. */
export function trackedTickers(data: AppData, valuation: PortfolioValuation): string[] {
  return [
    ...new Set([
      ...valuation.positions.map((p) => p.ticker),
      ...data.watchlist.map((w) => w.ticker),
      ...data.ledger.options.filter((o) => o.status === 'OPEN').map((o) => o.underlying),
    ]),
  ].sort();
}

/** Monedas que requieren tipo de cambio. */
export function neededCurrencies(data: AppData): string[] {
  return [
    ...new Set([
      ...data.accounts.map((a) => a.baseCurrency),
      ...data.ledger.trades.map((t) => t.currency),
      ...data.ledger.cashMovements.map((m) => m.currency),
      ...data.ledger.dividends.map((d) => d.currency),
      ...data.ledger.options.map((o) => o.currency),
      ...data.watchlist.map((w) => w.currency),
    ]),
  ];
}
