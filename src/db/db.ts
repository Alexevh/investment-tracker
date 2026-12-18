import Dexie, { type EntityTable } from 'dexie';
import type {
  Account,
  AppSettings,
  Broker,
  CashMovement,
  Dividend,
  FxRate,
  Fundamentals,
  Instrument,
  OptionTrade,
  Quote,
  Snapshot,
  Trade,
  WatchItem,
} from '../domain/types';

export interface SettingsRow {
  key: 'app';
  value: AppSettings;
}

/**
 * Base de datos local (IndexedDB). Nada sale del navegador.
 * Datos operativos: brokers, accounts, instruments, trades, cashMovements, dividends, options, watchlist.
 * Caché: quotes, fxRates (se pueden regenerar).
 * Histórico: snapshots (inmutables una vez cerrados).
 */
export class PortfolioDB extends Dexie {
  brokers!: EntityTable<Broker, 'id'>;
  accounts!: EntityTable<Account, 'id'>;
  instruments!: EntityTable<Instrument, 'ticker'>;
  trades!: EntityTable<Trade, 'id'>;
  cashMovements!: EntityTable<CashMovement, 'id'>;
  dividends!: EntityTable<Dividend, 'id'>;
  options!: EntityTable<OptionTrade, 'id'>;
  watchlist!: EntityTable<WatchItem, 'id'>;
  quotes!: EntityTable<Quote, 'ticker'>;
  fxRates!: EntityTable<FxRate, 'pair'>;
  snapshots!: EntityTable<Snapshot, 'id'>;
  settings!: EntityTable<SettingsRow, 'key'>;
  fundamentals!: EntityTable<Fundamentals, 'ticker'>;

  constructor(name = 'portfolio-tracker') {
    super(name);
    this.version(1).stores({
      brokers: 'id, name',
      accounts: 'id, brokerId, name',
      instruments: 'ticker',
      trades: 'id, accountId, ticker, date, [accountId+ticker]',
      cashMovements: 'id, accountId, date',
      dividends: 'id, accountId, ticker, payDate',
      options: 'id, accountId, underlying, status, openDate, expirationDate',
      watchlist: 'id, ticker',
      quotes: 'ticker',
      fxRates: 'pair, base, quote',
      snapshots: 'id, year, status',
      settings: 'key',
    });
    // v2: datos fundamentales por ticker (análisis de valor intrínseco de la watchlist).
    this.version(2).stores({ fundamentals: 'ticker' });
  }
}

export const db = new PortfolioDB();

/** Tablas con datos del usuario (todo menos cachés). */
export const DATA_TABLES = ['brokers', 'accounts', 'instruments', 'trades', 'cashMovements', 'dividends', 'options', 'watchlist', 'fundamentals', 'snapshots', 'settings'] as const;
