/**
 * Modelos de datos del dominio.
 *
 * Principio central: el LEDGER es la fuente de verdad. Las posiciones y los saldos de
 * efectivo NO se almacenan: se derivan de Trades, CashMovements, Dividends y OptionTrades.
 * Así no existe doble contabilidad y el estado puede reconstruirse a cualquier fecha.
 *
 * Los importes se guardan como `number` (JSON-friendly) y toda la aritmética se hace con
 * decimal.js en src/domain/money.ts. Un number con <=15 dígitos significativos se
 * convierte a Decimal sin pérdida, por lo que el redondeo solo ocurre al mostrar.
 */

export type ID = string;
/** Código ISO 4217, p.ej. "USD", "EUR". */
export type Currency = string;
/** Fecha calendario local "YYYY-MM-DD". */
export type ISODate = string;
/** Timestamp ISO 8601 completo. */
export type ISODateTime = string;
/** Período mensual "YYYY-MM". */
export type PeriodKey = string;

export interface Broker {
  id: ID;
  name: string;
  notes?: string;
  createdAt: ISODateTime;
}

export interface Account {
  id: ID;
  brokerId: ID;
  name: string;
  baseCurrency: Currency;
  notes?: string;
  /** Orden elegido por el usuario en los listados por cuenta (menor = primero). */
  sortOrder?: number;
  createdAt: ISODateTime;
}

/** Metadatos de un ticker, compartidos por todas las cuentas. */
export interface Instrument {
  ticker: string;
  name: string;
  currency: Currency;
  /** Símbolo alternativo para el proveedor de cotizaciones (p.ej. "SAN.MC"). */
  quoteSymbol?: string;
  notes?: string;
}

export type TradeSide = 'BUY' | 'SELL';

export interface TradeOrigin {
  kind: 'OPTION_ASSIGNMENT';
  optionId: ID;
}

/** Compra o venta de acciones. Una "posición" es el agregado de sus trades. */
export interface Trade {
  id: ID;
  accountId: ID;
  ticker: string;
  side: TradeSide;
  date: ISODate;
  quantity: number;
  price: number;
  fees: number;
  currency: Currency;
  /**
   * false para cargar posiciones preexistentes o transferidas sin mover el efectivo
   * de la cuenta (el efectivo se carga aparte con un ajuste de saldo).
   */
  affectsCash: boolean;
  origin?: TradeOrigin;
  notes?: string;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export type CashMovementType = 'DEPOSIT' | 'WITHDRAWAL' | 'FEE' | 'INTEREST' | 'ADJUSTMENT';

export interface CashMovement {
  id: ID;
  accountId: ID;
  date: ISODate;
  type: CashMovementType;
  /** Positivo para DEPOSIT/WITHDRAWAL/FEE/INTEREST (el signo lo da el tipo); con signo para ADJUSTMENT. */
  amount: number;
  currency: Currency;
  notes?: string;
  createdAt: ISODateTime;
}

export interface Dividend {
  id: ID;
  accountId: ID;
  ticker: string;
  payDate: ISODate;
  exDate?: ISODate;
  shares: number;
  amountPerShare: number;
  /** shares × amountPerShare */
  grossAmount: number;
  withholdingTax: number;
  /** Importe efectivamente recibido (bruto − retención). Cuenta como ingreso en el cash flow. */
  netAmount: number;
  /** Si es true, el neto se suma al efectivo de la cuenta. Por defecto no (muchos se reinvierten automáticamente). */
  affectsCash?: boolean;
  currency: Currency;
  notes?: string;
  createdAt: ISODateTime;
}

export type OptionStrategy = 'COVERED_CALL' | 'CASH_SECURED_PUT';
export type OptionType = 'CALL' | 'PUT';
export type OptionStatus = 'OPEN' | 'CLOSED' | 'EXPIRED' | 'ASSIGNED';
/** Base para calcular el capital comprometido de una Covered Call. */
export type CoveredCallReference = 'STRIKE' | 'UNDERLYING_AT_OPEN' | 'AVG_COST' | 'MANUAL';

/** Venta de una opción (Covered Call o Cash Secured Put). */
export interface OptionTrade {
  id: ID;
  accountId: ID;
  underlying: string;
  strategy: OptionStrategy;
  optionType: OptionType;
  strike: number;
  openDate: ISODate;
  expirationDate: ISODate;
  contracts: number;
  multiplier: number;
  premiumPerShare: number;
  openFees: number;
  currency: Currency;
  /** Solo Covered Call: precio de referencia por acción para el capital comprometido. */
  referenceBasis?: CoveredCallReference;
  referencePrice?: number;
  status: OptionStatus;
  closeDate?: ISODate;
  /** Precio por acción pagado al recomprar (status CLOSED). */
  closePricePerShare?: number;
  closeFees?: number;
  /** Trade generado automáticamente al asignarse. */
  assignmentTradeId?: ID;
  notes?: string;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export type WatchAlertType = 'BELOW' | 'ABOVE' | 'REACH';

export interface WatchItem {
  id: ID;
  ticker: string;
  name: string;
  /** Precio objetivo de la alerta; 0 = sin alerta configurada (solo seguimiento/análisis). */
  targetPrice: number;
  currency: Currency;
  /** BELOW: alerta si precio ≤ objetivo. ABOVE: alerta si precio ≥ objetivo. REACH: alerta si |dif| ≤ tolerancia. */
  alertType: WatchAlertType;
  tolerancePct: number;
  comments?: string;
  createdAt: ISODateTime;
}

/** Datos fundamentales por acción usados por los modelos de valuación. */
export interface FundamentalsData {
  /** Beneficio por acción de los últimos 12 meses. */
  eps?: number;
  /** Valor libro (patrimonio neto) por acción. */
  bookValuePerShare?: number;
  /** Flujo de caja libre por acción (flujo operativo − capex) / acciones. */
  fcfPerShare?: number;
  /** Crecimiento anual esperado de beneficios/FCF para los próximos 5 años, en %. */
  growthPct?: number;
  /** Dividendo anual por acción. */
  dividendPerShare?: number;
  /** REITs: FFO por acción (beneficio neto + depreciación inmobiliaria − ganancias por venta de propiedades). */
  ffoPerShare?: number;
  /** REITs: AFFO por acción (FFO − capex de mantenimiento y otros ajustes). */
  affoPerShare?: number;
}

export type FundamentalsField = keyof FundamentalsData;

/** Métricas de calidad del negocio. Importes totales en la moneda del balance; márgenes, ROIC y crecimientos en %. */
export interface QualityData {
  netIncomeTtm?: number;
  /** Promedio anual de los últimos 5 años (20 trimestres); igual para el resto de los campos `5y` de importes. */
  netIncome5y?: number;
  fcfTtm?: number;
  fcf5y?: number;
  dividendsTtm?: number;
  dividends5y?: number;
  profitMarginTtm?: number;
  profitMargin5y?: number;
  grossMarginTtm?: number;
  grossMargin5y?: number;
  roicTtm?: number;
  roic5y?: number;
  /** Crecimiento anual compuesto de los ingresos. */
  revenueGrowth3y?: number;
  revenueGrowth5y?: number;
  revenueGrowth10y?: number;
  /** Aumento del goodwill en 5 años, en % de los ingresos anuales: aproxima las adquisiciones. */
  goodwillChangePct?: number;
  revenueTtm?: number;
  revenue5y?: number;
  /** 12 meses que terminaron hace 5 años. */
  netIncome5yAgo?: number;
  fcf5yAgo?: number;
  sharesOutstanding?: number;
  /** Variación de las acciones en circulación en 5 años, en %. */
  sharesChange5yPct?: number;
  longTermDebt?: number;
  revenueGrowth1y?: number;
  profitMargin10y?: number;
  roic10y?: number;
  fcfMarginTtm?: number;
  fcfMargin5y?: number;
  fcfMargin10y?: number;
}

/** Supuestos de un escenario; crecimiento y márgenes en %. */
export interface ScenarioCase {
  growthPct: number;
  netMarginPct: number;
  fcfMarginPct: number;
  pe: number;
  pfcf: number;
}
export interface ScenarioInputs {
  years: number;
  returnPct: number;
  /** P/E y P/FCF de salida distintos. Sin valor: separados solo si difieren. */
  separateMultiples?: boolean;
  low: ScenarioCase;
  mid: ScenarioCase;
  high: ScenarioCase;
}

/** Fechas de presentación de resultados. */
export interface EarningsDates {
  /** Última presentación conocida. */
  last?: ISODate;
  /** Próxima presentación (estimada: puede cambiar). */
  next?: ISODate;
  checkedAt: ISODateTime;
}

/** Fundamentales de un ticker: lo obtenido del proveedor y las correcciones del usuario, por separado. */
export interface Fundamentals {
  ticker: string;
  fetched: FundamentalsData;
  /** Proveedor de cada dato obtenido (p.ej. growthPct: 'Alpha Vantage (BPA 2020→2025)'). */
  sources: Partial<Record<FundamentalsField | 'isReit', string>>;
  /** Moneda en la que informa el proveedor, si la informa. */
  currency?: Currency;
  /** El proveedor la clasifica como REIT / inmobiliaria. */
  isReit?: boolean;
  /** Clasificación elegida por el usuario (tiene prioridad sobre la detectada). */
  isReitOverride?: boolean;
  fetchedAt?: ISODateTime;
  fetchError?: string;
  /** Valores ingresados a mano; tienen prioridad sobre los obtenidos. */
  overrides: FundamentalsData;
  /** Métricas de calidad obtenidas junto con los fundamentales (parciales). */
  quality?: QualityData;
  /** Métricas calculadas con los estados contables completos (se piden a demanda). */
  statements?: {
    data: QualityData;
    fetchedAt: ISODateTime;
    currency?: Currency;
    /** Cierre del último trimestre incluido. */
    quarter?: ISODate;
  };
  earnings?: EarningsDates;
  /** Escenarios ajustados por el usuario; sin valor se usan los sugeridos. */
  scenario?: ScenarioInputs;
  updatedAt: ISODateTime;
}

/** Supuestos de los modelos de valor intrínseco (configurables). */
export interface ValuationAssumptions {
  /** Rendimiento actual de bonos corporativos AAA (Graham, Y), en %. */
  aaaYieldPct: number;
  /** Tope de crecimiento aplicado en todos los modelos, en %. */
  maxGrowthPct: number;
  /** Tasa de descuento del DCF clásico, en %. */
  discountRatePct: number;
  /** Crecimiento perpetuo del valor terminal del DCF, en %. */
  terminalGrowthPct: number;
  /** Tasa exigida (hurdle) del DCF de Pabrai, en %. */
  pabraiDiscountRatePct: number;
  /** Múltiplo de salida sobre el FCF del año 10 en el DCF de Pabrai. */
  pabraiExitMultiple: number;
  /** Margen de seguridad para el precio de compra, en %. */
  marginOfSafetyPct: number;
  /** REITs: múltiplo P/FFO (o P/AFFO) considerado justo. */
  reitFairPffo: number;
  /** REITs: retorno exigido del modelo de dividendos descontados (Gordon), en %. */
  reitRequiredReturnPct: number;
}

export const DEFAULT_VALUATION: ValuationAssumptions = {
  aaaYieldPct: 5,
  maxGrowthPct: 20,
  discountRatePct: 10,
  terminalGrowthPct: 2.5,
  pabraiDiscountRatePct: 15,
  pabraiExitMultiple: 10,
  marginOfSafetyPct: 30,
  reitFairPffo: 15,
  reitRequiredReturnPct: 9,
};

export interface Quote {
  ticker: string;
  price: number;
  currency?: Currency;
  previousClose?: number;
  change?: number;
  changePct?: number;
  /** Momento del dato según el proveedor (último trade / cierre). */
  marketTime?: ISODateTime;
  /** Momento en que la app obtuvo el dato. */
  fetchedAt: ISODateTime;
  provider: string;
  manual?: boolean;
}

/** 1 unidad de `base` = `rate` unidades de `quote`. `base` es siempre la moneda de reporte. */
export interface FxRate {
  pair: string; // "USD/EUR"
  base: Currency;
  quote: Currency;
  rate: number;
  date: ISODate;
  fetchedAt: ISODateTime;
  source: string;
  manual?: boolean;
}

export type QuoteProviderId = 'finnhub' | 'twelvedata' | 'alphavantage' | 'fmp';

export interface ProviderConfig {
  id: QuoteProviderId;
  enabled: boolean;
  apiKey: string;
}

/** Meta anual de ingresos, en la moneda en que se definió. */
export interface IncomeGoal {
  amount: number;
  currency: Currency;
}

export interface AppSettings {
  reportingCurrency: Currency;
  providers: ProviderConfig[];
  /**
   * Intervalo de consulta online (minutos). Una cotización obtenida hace menos de este plazo
   * no se vuelve a pedir automáticamente; solo se consulta antes al agregar una posición
   * o con el botón de actualización manual.
   */
  autoRefreshMinutes: number;
  /** @deprecated reemplazado por autoRefreshMinutes; se conserva por compatibilidad de backups. */
  cacheTtlMinutes: number;
  /** Una cotización obtenida hace más de N minutos se marca como desactualizada. */
  staleAfterMinutes: number;
  /** Revisión de la política de configuración (para migrar valores por defecto viejos). */
  settingsRev?: number;
  /** Supuestos del análisis de valor intrínseco (watchlist). */
  valuation?: ValuationAssumptions;
  /** Metas de ingresos por año (dividendos y primas netas). */
  incomeGoals?: Record<string, IncomeGoal>;
}

export const SETTINGS_REV = 2;

export const DEFAULT_SETTINGS: AppSettings = {
  reportingCurrency: 'USD',
  providers: [
    { id: 'finnhub', enabled: true, apiKey: '' },
    { id: 'twelvedata', enabled: true, apiKey: '' },
    { id: 'alphavantage', enabled: false, apiKey: '' },
    { id: 'fmp', enabled: false, apiKey: '' },
  ],
  autoRefreshMinutes: 120,
  cacheTtlMinutes: 120,
  staleAfterMinutes: 180,
  settingsRev: SETTINGS_REV,
};

// ───────────────────────────── Snapshots ─────────────────────────────

export type SnapshotStatus = 'OPEN' | 'CLOSED';
export type SnapshotSource = 'AUTO' | 'MANUAL' | 'RECONSTRUCTED';

export interface SnapshotAccount {
  accountId: ID;
  accountName: string;
  brokerId: ID;
  brokerName: string;
  baseCurrency: Currency;
  /** Efectivo por moneda en la moneda original. */
  cash: Record<Currency, number>;
  /** Efectivo total convertido a moneda de reporte (null si falta algún tipo de cambio). */
  cashReporting: number | null;
}

export interface SnapshotPosition {
  accountId: ID;
  ticker: string;
  name: string;
  quantity: number;
  avgCost: number;
  costBasis: number;
  currency: Currency;
  price: number | null;
  priceAsOf: ISODateTime | null;
  priceSource: string | null;
  marketValue: number | null;
  marketValueReporting: number | null;
  costBasisReporting: number | null;
}

export interface IncomeTotals {
  dividends: number;
  premiums: number;
  buybacks: number;
  net: number;
}

export interface SnapshotCorrection {
  at: ISODateTime;
  reason: string;
  description: string;
}

export interface AllocationSlice {
  key: string;
  label: string;
  value: number;
  pct: number;
}

export interface Snapshot {
  id: PeriodKey;
  year: number;
  month: number; // 1-12
  status: SnapshotStatus;
  source: SnapshotSource;
  /** Último día del período: el ledger se evalúa hasta esta fecha inclusive. */
  periodEnd: ISODate;
  generatedAt: ISODateTime;
  closedAt?: ISODateTime;
  reportingCurrency: Currency;
  /** Tipos de cambio usados (1 reporting = rate moneda). */
  fxRates: Record<Currency, { rate: number; date: ISODate; source: string }>;
  accounts: SnapshotAccount[];
  positions: SnapshotPosition[];
  totals: {
    positionsValue: number;
    cash: number;
    totalValue: number;
    invested: number;
    unrealizedPnl: number;
    missingQuotes: string[];
    missingFx: Currency[];
  };
  income: {
    month: IncomeTotals;
    ytd: IncomeTotals;
    cumulative: IncomeTotals;
    /** Ingresos del mes en moneda original. */
    monthByCurrency: Record<Currency, IncomeTotals>;
  };
  allocation: {
    byTicker: AllocationSlice[];
    byAccount: AllocationSlice[];
    cashVsInvested: AllocationSlice[];
  };
  corrections: SnapshotCorrection[];
  notes?: string;
}
