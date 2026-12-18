import { D, toNum } from './money';
import { daysBetween, todayISO } from './dates';
import type { ISODate, OptionTrade } from './types';

/** Prima total cobrada = prima por acción × multiplicador × contratos. */
export const optionPremiumTotal = (o: Pick<OptionTrade, 'premiumPerShare' | 'multiplier' | 'contracts'>): number =>
  toNum(D(o.premiumPerShare).times(o.multiplier).times(o.contracts));

/** Acciones cubiertas/comprometidas por la operación. */
export const optionShares = (o: Pick<OptionTrade, 'multiplier' | 'contracts'>): number => toNum(D(o.multiplier).times(o.contracts));

/** Precio por acción usado como base del capital comprometido. */
export function capitalReferencePrice(o: Pick<OptionTrade, 'strategy' | 'strike' | 'referenceBasis' | 'referencePrice'>): number | null {
  if (o.strategy === 'CASH_SECURED_PUT') return o.strike;
  if (o.referenceBasis === 'STRIKE') return o.strike;
  return o.referencePrice && o.referencePrice > 0 ? o.referencePrice : null;
}

/**
 * Capital comprometido:
 * - Cash Secured Put: strike × multiplicador × contratos.
 * - Covered Call: precio de referencia elegido × multiplicador × contratos.
 */
export function optionCapital(o: Pick<OptionTrade, 'strategy' | 'strike' | 'referenceBasis' | 'referencePrice' | 'multiplier' | 'contracts'>): number | null {
  const ref = capitalReferencePrice(o);
  return ref === null ? null : toNum(D(ref).times(o.multiplier).times(o.contracts));
}

export interface OptionMetrics {
  premiumTotal: number;
  capital: number | null;
  /** Prima total / capital × 100. */
  returnPct: number | null;
  /** Duración total de la operación en días (apertura → vencimiento, mínimo 1). */
  totalDays: number;
  /** Retorno % × 365 / días de la operación. */
  annualizedPct: number | null;
  /** Retorno % / días de la operación. */
  dailyPct: number | null;
  /** Días restantes hasta el vencimiento (0 si ya venció). Null si la operación ya no está abierta. */
  daysRemaining: number | null;
  /** Abierta con vencimiento pasado: el usuario debe marcarla como expirada/asignada/cerrada. */
  needsUpdate: boolean;
  /** Costo de recompra (solo CLOSED). */
  buybackCost: number;
  totalFees: number;
  /**
   * Resultado neto realizado de la opción. NULL mientras está abierta: la prima está cobrada pero
   * la obligación sigue vigente, por lo que no se contabiliza como beneficio definitivo.
   * En ASSIGNED es el resultado de la opción; el resultado de las acciones va por el trade generado.
   */
  realizedPnl: number | null;
  /** Punto de equilibrio por acción. */
  breakeven: number | null;
}

export function optionMetrics(o: OptionTrade, today: ISODate = todayISO()): OptionMetrics {
  const premiumTotal = optionPremiumTotal(o);
  const capital = optionCapital(o);
  const totalDays = Math.max(1, daysBetween(o.openDate, o.expirationDate));
  const returnPct = capital ? toNum(D(premiumTotal).div(capital).times(100), 6) : null;
  const annualizedPct = returnPct === null ? null : toNum(D(returnPct).times(365).div(totalDays), 6);
  const dailyPct = returnPct === null ? null : toNum(D(returnPct).div(totalDays), 6);
  const isOpen = o.status === 'OPEN';
  const daysRemaining = isOpen ? Math.max(0, daysBetween(today, o.expirationDate)) : null;
  const buybackCost = o.status === 'CLOSED' ? toNum(D(o.closePricePerShare ?? 0).times(o.multiplier).times(o.contracts)) : 0;
  const totalFees = toNum(D(o.openFees).plus(o.status === 'OPEN' ? 0 : o.closeFees ?? 0));
  const realizedPnl = isOpen ? null : toNum(D(premiumTotal).minus(buybackCost).minus(totalFees));
  const ref = capitalReferencePrice(o);
  const breakeven =
    o.strategy === 'CASH_SECURED_PUT' ? toNum(D(o.strike).minus(o.premiumPerShare)) : ref === null ? null : toNum(D(ref).minus(o.premiumPerShare));
  return {
    premiumTotal,
    capital,
    returnPct,
    totalDays,
    annualizedPct,
    dailyPct,
    daysRemaining,
    needsUpdate: isOpen && o.expirationDate < today,
    buybackCost,
    totalFees,
    realizedPnl,
    breakeven,
  };
}

export const STRATEGY_LABEL: Record<OptionTrade['strategy'], string> = {
  COVERED_CALL: 'Covered Call',
  CASH_SECURED_PUT: 'Cash Secured Put',
};

export const STATUS_LABEL: Record<OptionTrade['status'], string> = {
  OPEN: 'Abierta',
  CLOSED: 'Cerrada',
  EXPIRED: 'Expirada',
  ASSIGNED: 'Asignada',
};

export type MoneynessState = 'OTM' | 'NEAR' | 'ITM';

export interface StrikeDistance {
  /** Margen (%) que le queda al subyacente antes de quedar ITM: positivo = OTM, negativo = ITM. */
  cushionPct: number;
  state: MoneynessState;
}

/**
 * Distancia entre el precio actual y el strike de una opción vendida.
 * - Covered Call (call vendida): queda ITM si el precio supera el strike → margen = (strike − precio) / precio.
 * - Cash Secured Put (put vendida): queda ITM si el precio cae bajo el strike → margen = (precio − strike) / precio.
 * NEAR = OTM pero a menos de `nearPct` % del strike.
 */
export function strikeDistance(o: Pick<OptionTrade, 'strategy' | 'strike'>, price: number | null | undefined, nearPct = 5): StrikeDistance | null {
  if (!price || !(price > 0) || !(o.strike > 0)) return null;
  const diff = o.strategy === 'COVERED_CALL' ? D(o.strike).minus(price) : D(price).minus(o.strike);
  const cushionPct = toNum(diff.div(price).times(100), 4);
  const state: MoneynessState = cushionPct < 0 ? 'ITM' : cushionPct < nearPct ? 'NEAR' : 'OTM';
  return { cushionPct, state };
}
