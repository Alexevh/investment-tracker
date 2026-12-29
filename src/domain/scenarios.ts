import { sameCurrency } from './pillars';
import type { FundamentalsData, QualityData, ScenarioCase, ScenarioInputs, ValuationAssumptions } from './types';

/**
 * Valor por escenarios: proyecta los ingresos por acción, les aplica un margen y un múltiplo de
 * salida, y descuenta al retorno deseado. No suma dividendos ni caja, no resta deuda y supone que
 * la cantidad de acciones no cambia.
 */

export const CASES = ['low', 'mid', 'high'] as const;
export type CaseId = (typeof CASES)[number];

export interface ScenarioResult {
  byEarnings: number | null;
  byFcf: number | null;
  /** Promedio de los métodos que aplican. */
  value: number | null;
  upsidePct: number | null;
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Ingresos por acción: del balance si comparte moneda con la cotización; si no, BPA ÷ margen neto. */
export function revenuePerShare(q: QualityData, inputs: FundamentalsData, currency: { quote?: string; statements?: string } = {}): number | null {
  if (q.revenueTtm && q.sharesOutstanding && sameCurrency(currency.quote, currency.statements)) return q.revenueTtm / q.sharesOutstanding;
  if (inputs.eps && inputs.eps > 0 && q.profitMarginTtm && q.profitMarginTtm > 0) return inputs.eps / (q.profitMarginTtm / 100);
  return null;
}

/** Punto de partida según la historia de la empresa; el usuario debería ajustarlo. */
export function defaultScenario(q: QualityData, inputs: FundamentalsData, rps: number | null, a: ValuationAssumptions): ScenarioInputs {
  const g = Math.min(q.revenueGrowth5y ?? q.revenueGrowth3y ?? 5, a.maxGrowthPct);
  const spread = Math.max(2, Math.abs(g) / 2);
  const net = q.profitMargin5y ?? q.profitMarginTtm ?? 0;
  const fcf = q.fcf5y !== undefined && q.revenue5y ? (q.fcf5y / q.revenue5y) * 100 : rps && inputs.fcfPerShare !== undefined ? (inputs.fcfPerShare / rps) * 100 : 0;
  // Con margen negativo, "bajo" tiene que seguir siendo el peor caso.
  const margin = (m: number, k: number) => r1(m + Math.abs(m) * k);
  const make = (growthPct: number, k: number, multiple: number): ScenarioCase => ({
    growthPct: r1(growthPct),
    netMarginPct: margin(net, k),
    fcfMarginPct: margin(fcf, k),
    pe: multiple,
    pfcf: multiple,
  });
  return {
    years: 10,
    returnPct: a.discountRatePct,
    low: make(g - spread, -0.15, 12),
    mid: make(g, 0, 16),
    high: make(Math.min(g + spread, a.maxGrowthPct), 0.15, 20),
  };
}

export function scenarioValue(rps: number | null, c: ScenarioCase, years: number, returnPct: number, price?: number | null): ScenarioResult {
  if (!rps || rps <= 0 || !(years >= 1) || !(returnPct > -100) || c.growthPct <= -100) return { byEarnings: null, byFcf: null, value: null, upsidePct: null };
  const factor = (rps * (1 + c.growthPct / 100) ** years) / (1 + returnPct / 100) ** years;
  const calc = (marginPct: number, multiple: number) => (marginPct > 0 && multiple > 0 ? r2(factor * (marginPct / 100) * multiple) : null);
  const byEarnings = calc(c.netMarginPct, c.pe);
  const byFcf = calc(c.fcfMarginPct, c.pfcf);
  const vals = [byEarnings, byFcf].filter((v): v is number => v !== null);
  const value = vals.length ? r2(vals.reduce((x, y) => x + y, 0) / vals.length) : null;
  return { byEarnings, byFcf, value, upsidePct: value !== null && price && price > 0 ? r2((value / price - 1) * 100) : null };
}
