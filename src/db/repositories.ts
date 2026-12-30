import { db } from './db';
import { D, toNum } from '../domain/money';
import { computePositions, heldQuantity, cashBalances } from '../domain/ledger';
import { nowISO, periodOf, todayISO } from '../domain/dates';
import { mergeEarnings } from '../domain/earnings';
import { optionShares } from '../domain/options';
import { compareAccounts } from '../domain/valuation';
import {
  DEFAULT_SETTINGS,
  DEFAULT_VALUATION,
  SETTINGS_REV,
  type Account,
  type AppSettings,
  type Broker,
  type CashMovement,
  type Currency,
  type Dividend,
  type Fundamentals,
  type FundamentalsData,
  type ID,
  type ISODate,
  type Instrument,
  type OptionTrade,
  type QualityData,
  type Quote,
  type ScenarioInputs,
  type Trade,
  type WatchItem,
} from '../domain/types';

/**
 * Capa de persistencia con reglas de negocio. Las vistas nunca escriben en Dexie directamente:
 * todas las escrituras pasan por aquí para garantizar la consistencia del ledger.
 */

export class ValidationError extends Error {}

export const newId = (): ID => crypto.randomUUID();
export const normTicker = (t: string): string => t.trim().toUpperCase();
const normCur = (c: string): Currency => c.trim().toUpperCase();
const assert = (cond: unknown, msg: string): void => {
  if (!cond) throw new ValidationError(msg);
};
const isPos = (n: number) => Number.isFinite(n) && n > 0;
const isNonNeg = (n: number) => Number.isFinite(n) && n >= 0;
const isDate = (s: string | undefined) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

// ───────────────────────────── Settings ─────────────────────────────

export async function getSettings(): Promise<AppSettings> {
  const row = await db.settings.get('app');
  return mergeSettings(row?.value);
}

export function mergeSettings(v: Partial<AppSettings> | undefined): AppSettings {
  const base = { ...DEFAULT_SETTINGS, ...(v ?? {}) };
  // Garantiza que todos los proveedores conocidos estén presentes, respetando el orden guardado.
  const saved = v?.providers ?? [];
  const ids = new Set(saved.map((p) => p.id));
  base.providers = [...saved, ...DEFAULT_SETTINGS.providers.filter((p) => !ids.has(p.id))];
  // Rev 2: las cotizaciones online se consultan como máximo cada 2 horas (antes 15 min).
  if (v && (v.settingsRev ?? 1) < 2) {
    base.autoRefreshMinutes = Math.max(base.autoRefreshMinutes || 0, 120);
    base.cacheTtlMinutes = base.autoRefreshMinutes;
    base.staleAfterMinutes = Math.max(base.staleAfterMinutes, 180);
  }
  base.settingsRev = SETTINGS_REV;
  base.valuation = { ...DEFAULT_VALUATION, ...(v?.valuation ?? {}) };
  return base;
}

export async function saveSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const next = { ...(await getSettings()), ...patch };
  next.reportingCurrency = normCur(next.reportingCurrency);
  await db.settings.put({ key: 'app', value: next });
  return next;
}

// ───────────────────────────── Brokers / cuentas ─────────────────────────────

export async function saveBroker(b: Partial<Broker> & { name: string }): Promise<Broker> {
  assert(b.name.trim(), 'El nombre del broker es obligatorio');
  const row: Broker = { id: b.id ?? newId(), name: b.name.trim(), notes: b.notes, createdAt: b.createdAt ?? nowISO() };
  await db.brokers.put(row);
  return row;
}

export async function deleteBroker(id: ID): Promise<void> {
  const n = await db.accounts.where('brokerId').equals(id).count();
  assert(n === 0, 'No se puede eliminar un broker con cuentas. Eliminá primero sus cuentas.');
  await db.brokers.delete(id);
}

export async function saveAccount(a: Partial<Account> & { name: string; brokerId: ID; baseCurrency: string }): Promise<Account> {
  assert(a.name.trim(), 'El nombre de la cuenta es obligatorio');
  assert(await db.brokers.get(a.brokerId), 'Broker inexistente');
  assert(/^[A-Z]{3}$/.test(normCur(a.baseCurrency)), 'Moneda base inválida (código ISO de 3 letras)');
  const row: Account = {
    id: a.id ?? newId(),
    brokerId: a.brokerId,
    name: a.name.trim(),
    baseCurrency: normCur(a.baseCurrency),
    notes: a.notes,
    sortOrder: a.sortOrder ?? (a.id ? (await db.accounts.get(a.id))?.sortOrder : undefined),
    createdAt: a.createdAt ?? nowISO(),
  };
  await db.accounts.put(row);
  return row;
}

/**
 * Mueve una cuenta al lugar de otra (intercambio) en el orden de los listados por cuenta.
 * Normaliza el orden de todas las cuentas (0..n-1) para que quede estable.
 */
export async function swapAccountOrder(id: ID, otherId: ID): Promise<void> {
  await db.transaction('rw', db.accounts, db.brokers, async () => {
    const [accounts, brokers] = await Promise.all([db.accounts.toArray(), db.brokers.toArray()]);
    const bName = new Map(brokers.map((b) => [b.id, b.name]));
    const ordered = accounts
      .map((a) => ({ a, sortOrder: a.sortOrder, brokerName: bName.get(a.brokerId) ?? '', accountName: a.name }))
      .sort(compareAccounts)
      .map((x) => x.a);
    const i = ordered.findIndex((a) => a.id === id);
    const j = ordered.findIndex((a) => a.id === otherId);
    assert(i >= 0 && j >= 0, 'Cuenta inexistente');
    [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
    await db.accounts.bulkPut(ordered.map((a, k) => ({ ...a, sortOrder: k })));
  });
}

export async function deleteAccount(id: ID): Promise<void> {
  const counts = await Promise.all([
    db.trades.where('accountId').equals(id).count(),
    db.cashMovements.where('accountId').equals(id).count(),
    db.dividends.where('accountId').equals(id).count(),
    db.options.where('accountId').equals(id).count(),
  ]);
  assert(
    counts.every((c) => c === 0),
    'La cuenta tiene operaciones registradas (acciones, efectivo, dividendos u opciones). Eliminá primero esos registros para no perder historial.',
  );
  await db.accounts.delete(id);
}

// ───────────────────────────── Instrumentos ─────────────────────────────

export async function upsertInstrument(i: Instrument): Promise<void> {
  const ticker = normTicker(i.ticker);
  const prev = await db.instruments.get(ticker);
  await db.instruments.put({
    ...prev,
    ...i,
    ticker,
    name: i.name?.trim() || prev?.name || ticker,
    currency: normCur(i.currency || prev?.currency || 'USD'),
    quoteSymbol: i.quoteSymbol?.trim() || undefined,
  });
}

// ───────────────────────────── Trades ─────────────────────────────

/** Verifica que la secuencia de trades nunca venda más acciones de las que había. */
function assertNoOversell(trades: Trade[], accountId: ID, ticker: string): void {
  const seq = trades
    .filter((t) => t.accountId === accountId && t.ticker === ticker)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  let qty = D(0);
  for (const t of seq) {
    qty = t.side === 'BUY' ? qty.plus(t.quantity) : qty.minus(t.quantity);
    if (qty.isNegative()) {
      throw new ValidationError(
        `La operación deja la posición de ${ticker} en negativo el ${t.date} (faltan ${toNum(qty.negated())} acciones). Registrá primero la compra correspondiente.`,
      );
    }
  }
}

export type TradeInput = Omit<Trade, 'id' | 'createdAt' | 'updatedAt'> & { id?: ID; createdAt?: string };

function validateTrade(t: TradeInput): void {
  assert(t.accountId, 'Seleccioná una cuenta');
  assert(normTicker(t.ticker), 'El ticker es obligatorio');
  assert(isDate(t.date), 'Fecha inválida');
  assert(isPos(t.quantity), 'La cantidad debe ser mayor que 0');
  assert(isNonNeg(t.price), 'El precio no puede ser negativo');
  assert(isNonNeg(t.fees), 'Las comisiones no pueden ser negativas');
  assert(/^[A-Z]{3}$/.test(normCur(t.currency)), 'Moneda inválida');
}

/** Crea o actualiza un trade validando la consistencia de toda la secuencia de la posición. */
export async function saveTrade(input: TradeInput, opts: { allowLinked?: boolean } = {}): Promise<Trade> {
  validateTrade(input);
  return db.transaction('rw', db.trades, db.accounts, db.instruments, async () => {
    const ticker = normTicker(input.ticker);
    const prev = input.id ? await db.trades.get(input.id) : undefined;
    if (prev?.origin && !opts.allowLinked) {
      throw new ValidationError('Este trade fue generado por la asignación de una opción. Editá la opción en lugar del trade.');
    }
    assert(await db.accounts.get(input.accountId), 'Cuenta inexistente');
    const row: Trade = {
      ...input,
      id: input.id ?? newId(),
      ticker,
      currency: normCur(input.currency),
      createdAt: prev?.createdAt ?? input.createdAt ?? nowISO(),
      updatedAt: nowISO(),
    };
    const sameKey = await db.trades.where('[accountId+ticker]').equals([row.accountId, ticker]).toArray();
    const others = sameKey.filter((t) => t.id !== row.id);
    const otherCur = others.find((t) => t.currency !== row.currency);
    assert(!otherCur, `La posición de ${ticker} en esta cuenta está en ${otherCur?.currency}. Usá la misma moneda.`);
    assertNoOversell([...others, row], row.accountId, ticker);
    if (prev && (prev.accountId !== row.accountId || prev.ticker !== row.ticker)) {
      const prevKey = await db.trades.where('[accountId+ticker]').equals([prev.accountId, prev.ticker]).toArray();
      assertNoOversell(prevKey.filter((t) => t.id !== row.id), prev.accountId, prev.ticker);
    }
    await db.trades.put(row);
    if (!(await db.instruments.get(ticker))) {
      await db.instruments.put({ ticker, name: ticker, currency: row.currency });
    }
    return row;
  });
}

export async function deleteTrade(id: ID, opts: { allowLinked?: boolean } = {}): Promise<void> {
  await db.transaction('rw', db.trades, async () => {
    const t = await db.trades.get(id);
    if (!t) return;
    if (t.origin && !opts.allowLinked) {
      throw new ValidationError('Este trade proviene de la asignación de una opción. Cambiá el estado de la opción para eliminarlo.');
    }
    const rest = (await db.trades.where('[accountId+ticker]').equals([t.accountId, t.ticker]).toArray()).filter((x) => x.id !== id);
    assertNoOversell(rest, t.accountId, t.ticker);
    await db.trades.delete(id);
  });
}

// ───────────────────────────── Efectivo ─────────────────────────────

export async function saveCashMovement(m: Omit<CashMovement, 'id' | 'createdAt'> & { id?: ID; createdAt?: string }): Promise<CashMovement> {
  assert(m.accountId, 'Seleccioná una cuenta');
  assert(isDate(m.date), 'Fecha inválida');
  assert(Number.isFinite(m.amount) && m.amount !== 0, 'El importe debe ser distinto de 0');
  assert(m.type === 'ADJUSTMENT' || m.amount > 0, 'El importe debe ser positivo (el tipo indica si entra o sale)');
  const row: CashMovement = { ...m, id: m.id ?? newId(), currency: normCur(m.currency), createdAt: m.createdAt ?? nowISO() };
  await db.cashMovements.put(row);
  return row;
}

export const deleteCashMovement = (id: ID) => db.cashMovements.delete(id);

/**
 * Fija el saldo de una moneda en una cuenta registrando un ajuste por la diferencia.
 * No borra ni reescribe historial: deja trazabilidad del ajuste.
 */
export async function setCashBalance(accountId: ID, currency: Currency, target: number, date: ISODate, notes?: string): Promise<number> {
  const ledger = await loadLedger();
  const current = cashBalances(ledger, date).get(accountId)?.get(normCur(currency)) ?? 0;
  const diff = toNum(D(target).minus(current));
  if (diff !== 0) {
    await saveCashMovement({ accountId, currency, amount: diff, date, type: 'ADJUSTMENT', notes: notes || `Ajuste de saldo a ${target}` });
  }
  return diff;
}

export async function loadLedger() {
  const [trades, cashMovements, dividends, options] = await Promise.all([
    db.trades.toArray(),
    db.cashMovements.toArray(),
    db.dividends.toArray(),
    db.options.toArray(),
  ]);
  return { trades, cashMovements, dividends, options };
}

// ───────────────────────────── Dividendos ─────────────────────────────

export type DividendInput = Omit<Dividend, 'id' | 'createdAt' | 'grossAmount' | 'netAmount'> & {
  id?: ID;
  createdAt?: string;
  /** Si se indica, prevalece sobre bruto − retención (p.ej. importe exacto informado por el broker). */
  netAmount?: number;
};

/** Retención como porcentaje del bruto (acciones × dividendo por acción), redondeada a centavos. */
export function withholdingFromPct(shares: number, amountPerShare: number, pct: number): number {
  return toNum(D(shares).times(amountPerShare).times(pct).div(100).toDecimalPlaces(2, 4 /* ROUND_HALF_UP */));
}

export function computeDividendAmounts(d: Pick<DividendInput, 'shares' | 'amountPerShare' | 'withholdingTax' | 'netAmount'>) {
  const gross = toNum(D(d.shares).times(d.amountPerShare));
  const net = d.netAmount !== undefined && Number.isFinite(d.netAmount) ? d.netAmount : toNum(D(gross).minus(d.withholdingTax || 0));
  return { grossAmount: gross, netAmount: net };
}

export async function saveDividend(input: DividendInput): Promise<Dividend> {
  assert(input.accountId, 'Seleccioná una cuenta');
  assert(normTicker(input.ticker), 'El ticker es obligatorio');
  assert(isDate(input.payDate), 'Fecha de pago inválida');
  assert(!input.exDate || isDate(input.exDate), 'Fecha ex-dividendo inválida');
  assert(isPos(input.shares), 'La cantidad de acciones debe ser mayor que 0');
  assert(isPos(input.amountPerShare), 'El dividendo por acción debe ser mayor que 0');
  assert(isNonNeg(input.withholdingTax || 0), 'La retención no puede ser negativa');
  const amounts = computeDividendAmounts(input);
  assert(amounts.netAmount > 0, 'El importe neto recibido debe ser mayor que 0');
  const prev = input.id ? await db.dividends.get(input.id) : undefined;
  const row: Dividend = {
    ...input,
    ...amounts,
    id: input.id ?? newId(),
    ticker: normTicker(input.ticker),
    currency: normCur(input.currency),
    withholdingTax: input.withholdingTax || 0,
    affectsCash: !!input.affectsCash,
    exDate: input.exDate || undefined,
    createdAt: prev?.createdAt ?? input.createdAt ?? nowISO(),
  };
  await db.dividends.put(row);
  return row;
}

/** Posible duplicado: misma cuenta, ticker y fecha de pago. */
export async function findDuplicateDividend(d: { id?: ID; accountId: ID; ticker: string; payDate: ISODate }): Promise<Dividend | undefined> {
  const list = await db.dividends.where('payDate').equals(d.payDate).toArray();
  return list.find((x) => x.id !== d.id && x.accountId === d.accountId && x.ticker === normTicker(d.ticker));
}

export const deleteDividend = (id: ID) => db.dividends.delete(id);

// ───────────────────────────── Opciones ─────────────────────────────

export type OptionInput = Omit<OptionTrade, 'id' | 'createdAt' | 'updatedAt' | 'assignmentTradeId' | 'optionType'> & { id?: ID };

function validateOption(o: OptionInput): void {
  assert(o.accountId, 'Seleccioná una cuenta');
  assert(normTicker(o.underlying), 'El ticker subyacente es obligatorio');
  assert(isPos(o.strike), 'El strike debe ser mayor que 0');
  assert(Number.isInteger(o.contracts) && o.contracts > 0, 'La cantidad de contratos debe ser un entero mayor que 0');
  assert(isPos(o.multiplier), 'El multiplicador debe ser mayor que 0');
  assert(isNonNeg(o.premiumPerShare), 'La prima no puede ser negativa');
  assert(isNonNeg(o.openFees), 'Las comisiones no pueden ser negativas');
  assert(isDate(o.openDate) && isDate(o.expirationDate), 'Fechas inválidas');
  assert(o.expirationDate >= o.openDate, 'El vencimiento no puede ser anterior a la apertura');
  if (o.strategy === 'COVERED_CALL' && o.referenceBasis !== 'STRIKE') {
    assert(isPos(o.referencePrice ?? 0), 'Indicá el precio de referencia para el capital comprometido de la Covered Call');
  }
  if (o.status !== 'OPEN') {
    assert(isDate(o.closeDate), 'Indicá la fecha de cierre / expiración / asignación');
    assert(o.closeDate! >= o.openDate, 'La fecha de cierre no puede ser anterior a la apertura');
  }
  if (o.status === 'CLOSED') assert(isNonNeg(o.closePricePerShare ?? -1), 'Indicá el precio de recompra por acción');
  assert(isNonNeg(o.closeFees ?? 0), 'Las comisiones de cierre no pueden ser negativas');
}

/**
 * Guarda una opción y mantiene sincronizado el trade de asignación:
 * - CSP asignada → COMPRA de contratos × multiplicador acciones al strike.
 * - CC asignada → VENTA de contratos × multiplicador acciones al strike (requiere tenerlas).
 * Si deja de estar asignada, el trade generado se elimina.
 */
export async function saveOption(input: OptionInput): Promise<OptionTrade> {
  validateOption(input);
  return db.transaction('rw', db.options, db.trades, db.accounts, db.instruments, async () => {
    const prev = input.id ? await db.options.get(input.id) : undefined;
    const id = input.id ?? newId();
    const underlying = normTicker(input.underlying);
    const isOpen = input.status === 'OPEN';
    const row: OptionTrade = {
      ...input,
      id,
      underlying,
      currency: normCur(input.currency),
      optionType: input.strategy === 'COVERED_CALL' ? 'CALL' : 'PUT',
      closeDate: isOpen ? undefined : input.closeDate,
      closePricePerShare: input.status === 'CLOSED' ? input.closePricePerShare : undefined,
      closeFees: isOpen ? undefined : input.closeFees || 0,
      referencePrice: input.strategy === 'COVERED_CALL' ? (input.referenceBasis === 'STRIKE' ? input.strike : input.referencePrice) : undefined,
      referenceBasis: input.strategy === 'COVERED_CALL' ? input.referenceBasis : undefined,
      assignmentTradeId: prev?.assignmentTradeId,
      createdAt: prev?.createdAt ?? nowISO(),
      updatedAt: nowISO(),
    };

    if (row.status === 'ASSIGNED') {
      const tradeId = row.assignmentTradeId ?? newId();
      await saveTrade(
        {
          id: tradeId,
          accountId: row.accountId,
          ticker: underlying,
          side: row.strategy === 'CASH_SECURED_PUT' ? 'BUY' : 'SELL',
          date: row.closeDate!,
          quantity: optionShares(row),
          price: row.strike,
          fees: 0,
          currency: row.currency,
          affectsCash: true,
          origin: { kind: 'OPTION_ASSIGNMENT', optionId: id },
          notes: `Asignación ${row.strategy === 'CASH_SECURED_PUT' ? 'Cash Secured Put' : 'Covered Call'} ${underlying} ${row.strike}`,
        },
        { allowLinked: true },
      );
      row.assignmentTradeId = tradeId;
    } else if (row.assignmentTradeId) {
      await deleteTrade(row.assignmentTradeId, { allowLinked: true });
      row.assignmentTradeId = undefined;
    }
    await db.options.put(row);
    if (!(await db.instruments.get(underlying))) await db.instruments.put({ ticker: underlying, name: underlying, currency: row.currency });
    return row;
  });
}

export async function deleteOption(id: ID): Promise<void> {
  await db.transaction('rw', db.options, db.trades, async () => {
    const o = await db.options.get(id);
    if (!o) return;
    if (o.assignmentTradeId) await deleteTrade(o.assignmentTradeId, { allowLinked: true });
    await db.options.delete(id);
  });
}

/** Acciones disponibles para cubrir una Covered Call (para advertencias en la UI). */
export async function sharesAvailable(accountId: ID, ticker: string, date: ISODate): Promise<number> {
  const trades = await db.trades.where('[accountId+ticker]').equals([accountId, normTicker(ticker)]).toArray();
  return heldQuantity(trades, accountId, normTicker(ticker), date);
}

export async function averageCost(accountId: ID, ticker: string, date?: ISODate): Promise<number | null> {
  const trades = await db.trades.where('[accountId+ticker]').equals([accountId, normTicker(ticker)]).toArray();
  const p = computePositions(trades, date)[0];
  return p && p.quantity > 0 ? p.avgCost : null;
}

// ───────────────────────────── Watchlist ─────────────────────────────

export async function saveWatchItem(w: Omit<WatchItem, 'id' | 'createdAt'> & { id?: ID; createdAt?: string }): Promise<WatchItem> {
  assert(normTicker(w.ticker), 'El ticker es obligatorio');
  assert(isNonNeg(w.targetPrice), 'El precio objetivo no puede ser negativo (0 = sin alerta)');
  assert(isNonNeg(w.tolerancePct), 'La tolerancia no puede ser negativa');
  const row: WatchItem = { ...w, id: w.id ?? newId(), ticker: normTicker(w.ticker), currency: normCur(w.currency), createdAt: w.createdAt ?? nowISO() };
  await db.watchlist.put(row);
  if (!(await db.instruments.get(row.ticker))) await db.instruments.put({ ticker: row.ticker, name: row.name || row.ticker, currency: row.currency });
  return row;
}

export const deleteWatchItem = (id: ID) => db.watchlist.delete(id);

// ───────────────────────────── Cotizaciones ─────────────────────────────

export async function setManualQuote(ticker: string, price: number, currency?: string): Promise<void> {
  assert(isPos(price), 'El precio debe ser mayor que 0');
  const now = nowISO();
  const q: Quote = { ticker: normTicker(ticker), price, currency, fetchedAt: now, marketTime: now, provider: 'manual', manual: true };
  await db.quotes.put(q);
}

// ───────────────────────────── Snapshots ─────────────────────────────

/** ¿La fecha pertenece a un mes con snapshot cerrado? (para advertir que el snapshot no cambiará). */
export async function closedSnapshotFor(date: ISODate) {
  const s = await db.snapshots.get(periodOf(date));
  return s?.status === 'CLOSED' ? s : undefined;
}

// ───────────────────────────── Datos fundamentales ─────────────────────────────

const FUNDAMENTAL_FIELDS: (keyof FundamentalsData)[] = ['eps', 'bookValuePerShare', 'fcfPerShare', 'growthPct', 'dividendPerShare', 'ffoPerShare', 'affoPerShare'];

function cleanData(d: FundamentalsData): FundamentalsData {
  const out: FundamentalsData = {};
  for (const k of FUNDAMENTAL_FIELDS) {
    const v = d[k];
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
  }
  return out;
}

/** Guarda las correcciones manuales de un ticker (reemplaza todas; un campo vacío vuelve al dato del proveedor). */
export async function saveFundamentalOverrides(ticker: string, overrides: FundamentalsData, isReitOverride?: boolean): Promise<Fundamentals> {
  const t = normTicker(ticker);
  assert(t, 'Ticker obligatorio');
  const o = cleanData(overrides);
  assert(o.growthPct === undefined || (o.growthPct > -50 && o.growthPct < 100), 'El crecimiento debe estar entre −50 % y 100 %');
  assert(o.dividendPerShare === undefined || o.dividendPerShare >= 0, 'El dividendo no puede ser negativo');
  return db.transaction('rw', db.fundamentals, async () => {
    const cur = await db.fundamentals.get(t);
    const row: Fundamentals = { ticker: t, fetched: {}, sources: {}, ...cur, overrides: o, isReitOverride, updatedAt: nowISO() };
    await db.fundamentals.put(row);
    return row;
  });
}

/** Guarda las métricas calculadas con los estados contables, sin tocar el resto. */
export async function saveStatements(ticker: string, data: QualityData, currency?: string, quarter?: string): Promise<Fundamentals> {
  const t = normTicker(ticker);
  assert(t, 'Ticker obligatorio');
  return db.transaction('rw', db.fundamentals, async () => {
    const cur = await db.fundamentals.get(t);
    const row: Fundamentals = { ticker: t, fetched: {}, sources: {}, overrides: {}, ...cur, statements: { data, fetchedAt: nowISO(), currency, quarter }, updatedAt: nowISO() };
    await db.fundamentals.put(row);
    return row;
  });
}

/** Actualiza las fechas de presentación de resultados con las que informó el proveedor. */
export async function saveEarningsDates(ticker: string, dates: string[]): Promise<void> {
  const t = normTicker(ticker);
  await db.transaction('rw', db.fundamentals, async () => {
    const cur = await db.fundamentals.get(t);
    await db.fundamentals.put({ ticker: t, fetched: {}, sources: {}, overrides: {}, ...cur, earnings: mergeEarnings(cur?.earnings, dates, todayISO(), nowISO()), updatedAt: nowISO() });
  });
}

/** Guarda los escenarios del usuario; undefined vuelve a los sugeridos. */
export async function saveScenario(ticker: string, scenario: ScenarioInputs | undefined): Promise<Fundamentals> {
  const t = normTicker(ticker);
  assert(t, 'Ticker obligatorio');
  if (scenario) {
    assert(Number.isInteger(scenario.years) && scenario.years >= 1 && scenario.years <= 20, 'Los años de proyección deben estar entre 1 y 20');
    assert(isNonNeg(scenario.returnPct), 'El retorno deseado no puede ser negativo');
    for (const c of [scenario.low, scenario.mid, scenario.high]) assert(Object.values(c).every(Number.isFinite) && c.growthPct > -100, 'Revisá los supuestos de los escenarios');
  }
  return db.transaction('rw', db.fundamentals, async () => {
    const cur = await db.fundamentals.get(t);
    const row: Fundamentals = { ticker: t, fetched: {}, sources: {}, overrides: {}, ...cur, scenario, updatedAt: nowISO() };
    await db.fundamentals.put(row);
    return row;
  });
}

/** Registra lo obtenido de los proveedores sin tocar las correcciones del usuario. */
export async function saveFetchedFundamentals(ticker: string, r: { data: FundamentalsData; sources: Fundamentals['sources']; quality?: QualityData; currency?: string; isReit?: boolean; reitSource?: string; error?: string }): Promise<Fundamentals> {
  const t = normTicker(ticker);
  return db.transaction('rw', db.fundamentals, async () => {
    const cur = await db.fundamentals.get(t);
    const hasData = Object.keys(cleanData(r.data)).length > 0;
    const keep = !hasData || !!r.error;
    const row: Fundamentals = {
      ticker: t,
      overrides: cur?.overrides ?? {},
      // Si la consulta falla, en todo o en parte, se conservan los datos anteriores que no se pudieron renovar.
      fetched: { ...(keep ? cur?.fetched : {}), ...cleanData(r.data) },
      sources: { ...(keep ? cur?.sources : {}), ...(hasData ? { ...r.sources, ...(r.reitSource ? { isReit: r.reitSource } : {}) } : {}) },
      currency: r.currency ?? (keep ? cur?.currency : undefined),
      isReit: r.isReit ?? cur?.isReit,
      isReitOverride: cur?.isReitOverride,
      fetchedAt: hasData ? nowISO() : cur?.fetchedAt,
      fetchError: r.error,
      quality: r.quality && Object.keys(r.quality).length ? r.quality : cur?.quality,
      statements: cur?.statements,
      earnings: cur?.earnings,
      scenario: cur?.scenario,
      updatedAt: nowISO(),
    };
    await db.fundamentals.put(row);
    return row;
  });
}
