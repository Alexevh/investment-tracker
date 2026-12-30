import { z } from 'zod';

/**
 * Formato de backup versionado.
 * - Incrementar BACKUP_SCHEMA_VERSION ante cualquier cambio incompatible del modelo.
 * - Registrar en MIGRATIONS la función que lleva un backup de la versión N a la N+1.
 */
export const BACKUP_APP_ID = 'investment-portfolio-tracker';
export const BACKUP_SCHEMA_VERSION = 1;

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'fecha YYYY-MM-DD');
const datetime = z.string().min(10);
const cur = z.string().regex(/^[A-Z]{3}$/, 'moneda ISO de 3 letras');
const id = z.string().min(1);
const num = z.number().finite();
const nonNeg = num.min(0);
const pos = num.gt(0);
const opt = <T extends z.ZodTypeAny>(s: T) => s.optional().nullable().transform((v) => v ?? undefined);

export const brokerSchema = z.object({ id, name: z.string().min(1), notes: opt(z.string()), createdAt: datetime });
export const accountSchema = z.object({ id, brokerId: id, name: z.string().min(1), baseCurrency: cur, notes: opt(z.string()), sortOrder: opt(z.number()), createdAt: datetime });
export const instrumentSchema = z.object({ ticker: z.string().min(1), name: z.string(), currency: cur, quoteSymbol: opt(z.string()), notes: opt(z.string()) });
export const tradeSchema = z.object({
  id,
  accountId: id,
  ticker: z.string().min(1),
  side: z.enum(['BUY', 'SELL']),
  date,
  quantity: pos,
  price: nonNeg,
  fees: nonNeg,
  currency: cur,
  affectsCash: z.boolean(),
  origin: opt(z.object({ kind: z.literal('OPTION_ASSIGNMENT'), optionId: id })),
  notes: opt(z.string()),
  createdAt: datetime,
  updatedAt: datetime,
});
export const cashMovementSchema = z.object({
  id,
  accountId: id,
  date,
  type: z.enum(['DEPOSIT', 'WITHDRAWAL', 'FEE', 'INTEREST', 'ADJUSTMENT']),
  amount: num,
  currency: cur,
  notes: opt(z.string()),
  createdAt: datetime,
});
export const dividendSchema = z.object({
  id,
  accountId: id,
  ticker: z.string().min(1),
  payDate: date,
  exDate: opt(date),
  shares: pos,
  amountPerShare: pos,
  grossAmount: nonNeg,
  withholdingTax: nonNeg,
  netAmount: pos,
  affectsCash: opt(z.boolean()),
  currency: cur,
  notes: opt(z.string()),
  createdAt: datetime,
});
export const optionSchema = z.object({
  id,
  accountId: id,
  underlying: z.string().min(1),
  strategy: z.enum(['COVERED_CALL', 'CASH_SECURED_PUT']),
  optionType: z.enum(['CALL', 'PUT']),
  strike: pos,
  openDate: date,
  expirationDate: date,
  contracts: z.number().int().positive(),
  multiplier: pos,
  premiumPerShare: nonNeg,
  openFees: nonNeg,
  currency: cur,
  referenceBasis: opt(z.enum(['STRIKE', 'UNDERLYING_AT_OPEN', 'AVG_COST', 'MANUAL'])),
  referencePrice: opt(num),
  status: z.enum(['OPEN', 'CLOSED', 'EXPIRED', 'ASSIGNED']),
  closeDate: opt(date),
  closePricePerShare: opt(nonNeg),
  closeFees: opt(nonNeg),
  assignmentTradeId: opt(id),
  notes: opt(z.string()),
  createdAt: datetime,
  updatedAt: datetime,
});
export const watchItemSchema = z.object({
  id,
  ticker: z.string().min(1),
  name: z.string(),
  targetPrice: nonNeg,
  currency: cur,
  alertType: z.enum(['BELOW', 'ABOVE', 'REACH']),
  tolerancePct: nonNeg,
  comments: opt(z.string()),
  createdAt: datetime,
});
export const quoteSchema = z.object({
  ticker: z.string().min(1),
  price: pos,
  currency: opt(z.string()),
  previousClose: opt(num),
  change: opt(num),
  changePct: opt(num),
  marketTime: opt(z.string()),
  fetchedAt: datetime,
  provider: z.string(),
  manual: opt(z.boolean()),
});
export const fxRateSchema = z.object({ pair: z.string(), base: cur, quote: cur, rate: pos, date, fetchedAt: datetime, source: z.string(), manual: opt(z.boolean()) });

const incomeTotals = z.object({ dividends: num, premiums: num, buybacks: num, net: num });
const slice = z.object({ key: z.string(), label: z.string(), value: num, pct: num });
export const snapshotSchema = z.object({
  id: z.string().regex(/^\d{4}-\d{2}$/),
  year: z.number().int(),
  month: z.number().int().min(1).max(12),
  status: z.enum(['OPEN', 'CLOSED']),
  source: z.enum(['AUTO', 'MANUAL', 'RECONSTRUCTED']),
  periodEnd: date,
  generatedAt: datetime,
  closedAt: opt(datetime),
  reportingCurrency: cur,
  fxRates: z.record(z.string(), z.object({ rate: pos, date: z.string(), source: z.string() })),
  accounts: z.array(
    z.object({ accountId: id, accountName: z.string(), brokerId: z.string(), brokerName: z.string(), baseCurrency: cur, cash: z.record(z.string(), num), cashReporting: num.nullable() }),
  ),
  positions: z.array(
    z.object({
      accountId: id,
      ticker: z.string(),
      name: z.string(),
      quantity: num,
      avgCost: num,
      costBasis: num,
      currency: cur,
      price: num.nullable(),
      priceAsOf: z.string().nullable(),
      priceSource: z.string().nullable(),
      marketValue: num.nullable(),
      marketValueReporting: num.nullable(),
      costBasisReporting: num.nullable(),
    }),
  ),
  totals: z.object({ positionsValue: num, cash: num, totalValue: num, invested: num, unrealizedPnl: num, missingQuotes: z.array(z.string()), missingFx: z.array(z.string()) }),
  income: z.object({ month: incomeTotals, ytd: incomeTotals, cumulative: incomeTotals, monthByCurrency: z.record(z.string(), incomeTotals) }),
  allocation: z.object({ byTicker: z.array(slice), byAccount: z.array(slice), cashVsInvested: z.array(slice) }),
  corrections: z.array(z.object({ at: datetime, reason: z.string(), description: z.string() })),
  notes: opt(z.string()),
});

const fundamentalsData = z.object({
  eps: opt(num),
  bookValuePerShare: opt(num),
  fcfPerShare: opt(num),
  growthPct: opt(num),
  dividendPerShare: opt(num),
  ffoPerShare: opt(num),
  affoPerShare: opt(num),
});
const qualityData = z.object({
  netIncomeTtm: opt(num),
  netIncome5y: opt(num),
  fcfTtm: opt(num),
  fcf5y: opt(num),
  dividendsTtm: opt(num),
  dividends5y: opt(num),
  profitMarginTtm: opt(num),
  profitMargin5y: opt(num),
  grossMarginTtm: opt(num),
  grossMargin5y: opt(num),
  roicTtm: opt(num),
  roic5y: opt(num),
  revenueGrowth3y: opt(num),
  revenueGrowth5y: opt(num),
  revenueGrowth10y: opt(num),
  goodwillChangePct: opt(num),
  revenueTtm: opt(num),
  revenue5y: opt(num),
  netIncome5yAgo: opt(num),
  fcf5yAgo: opt(num),
  sharesOutstanding: opt(num),
  sharesChange5yPct: opt(num),
  longTermDebt: opt(num),
  revenueGrowth1y: opt(num),
  profitMargin10y: opt(num),
  roic10y: opt(num),
  fcfMarginTtm: opt(num),
  fcfMargin5y: opt(num),
  fcfMargin10y: opt(num),
});
const scenarioCase = z.object({ growthPct: num, netMarginPct: num, fcfMarginPct: num, pe: num, pfcf: num });
const scenarioSchema = z.object({ years: num, returnPct: num, separateMultiples: opt(z.boolean()), low: scenarioCase, mid: scenarioCase, high: scenarioCase });
export const fundamentalsSchema = z.object({
  ticker: z.string().min(1),
  fetched: fundamentalsData,
  sources: z.record(z.string(), z.string()).default({}),
  currency: opt(z.string()),
  isReit: opt(z.boolean()),
  isReitOverride: opt(z.boolean()),
  fetchedAt: opt(datetime),
  fetchError: opt(z.string()),
  overrides: fundamentalsData,
  quality: opt(qualityData),
  statements: opt(z.object({ data: qualityData, fetchedAt: datetime, currency: opt(z.string()), quarter: opt(z.string()) })),
  earnings: opt(z.object({ last: opt(z.string()), next: opt(z.string()), checkedAt: datetime })),
  scenario: opt(scenarioSchema),
  updatedAt: datetime,
});
const valuationSchema = z.object({
  aaaYieldPct: num,
  maxGrowthPct: num,
  discountRatePct: num,
  terminalGrowthPct: num,
  pabraiDiscountRatePct: num,
  pabraiExitMultiple: num,
  marginOfSafetyPct: num,
  reitFairPffo: opt(num),
  reitRequiredReturnPct: opt(num),
});

export const settingsSchema = z.object({
  reportingCurrency: cur,
  providers: z.array(z.object({ id: z.enum(['finnhub', 'twelvedata', 'alphavantage', 'fmp']), enabled: z.boolean(), apiKey: z.string() })),
  autoRefreshMinutes: nonNeg,
  cacheTtlMinutes: nonNeg,
  staleAfterMinutes: pos,
  settingsRev: opt(z.number().int()),
  valuation: opt(valuationSchema),
  incomeGoals: opt(z.record(z.string(), z.object({ amount: nonNeg, currency: cur }))),
});

export const backupSchema = z.object({
  app: z.literal(BACKUP_APP_ID),
  schemaVersion: z.literal(BACKUP_SCHEMA_VERSION),
  exportedAt: datetime,
  includesApiKeys: z.boolean(),
  data: z.object({
    brokers: z.array(brokerSchema),
    accounts: z.array(accountSchema),
    instruments: z.array(instrumentSchema),
    trades: z.array(tradeSchema),
    cashMovements: z.array(cashMovementSchema),
    dividends: z.array(dividendSchema),
    options: z.array(optionSchema),
    watchlist: z.array(watchItemSchema),
    fundamentals: z.array(fundamentalsSchema).default([]),
    snapshots: z.array(snapshotSchema),
    settings: settingsSchema,
    quotes: z.array(quoteSchema).default([]),
    fxRates: z.array(fxRateSchema).default([]),
  }),
});

export type BackupFile = z.infer<typeof backupSchema>;

/** Migraciones: MIGRATIONS[n] transforma un backup de la versión n a la n+1. */
export const MIGRATIONS: Record<number, (raw: Record<string, unknown>) => Record<string, unknown>> = {
  // 1: (raw) => ({ ...raw, schemaVersion: 2, data: { ...transformación } }),
};
