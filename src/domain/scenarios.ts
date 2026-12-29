import { sameCurrency } from './pillars';
import type { FundamentalsData, QualityData, ScenarioCase, ScenarioInputs, ValuationAssumptions } from './types';

/**
 * Valor por escenarios: proyecta los ingresos por acción, les aplica un margen y un múltiplo de
 * salida, y descuenta al retorno deseado. Por FCF suma además la caja generada cada año. Por
 * ganancias solo cuenta la venta: parte de la ganancia se reinvierte para crecer y sumarla la
 * contaría dos veces. No contempla la caja ni la deuda actuales, ni cambios en la cantidad de acciones.
 */

export const CASES = ['low', 'mid', 'high'] as const;
export type CaseId = (typeof CASES)[number];

export interface ScenarioResult {
  byEarnings: number | null;
  /** Flujos intermedios + venta. */
  byFcf: number | null;
  /** Valor presente del FCF de los años de proyección. */
  fcfFlows: number | null;
  /** Valor presente de la venta al múltiplo P/FCF. */
  fcfExit: number | null;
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

/** ¿El P/E y el P/FCF de salida se cargan por separado? */
export const usesSeparateMultiples = (s: ScenarioInputs): boolean => s.separateMultiples ?? CASES.some((c) => s[c].pe !== s[c].pfcf);

/** Une o separa los múltiplos; al unirlos, el P/E vale para ambos. */
export function setSeparateMultiples(s: ScenarioInputs, separate: boolean): ScenarioInputs {
  const join = (c: ScenarioCase): ScenarioCase => (separate ? c : { ...c, pfcf: c.pe });
  return { ...s, separateMultiples: separate, low: join(s.low), mid: join(s.mid), high: join(s.high) };
}

/** Cambia un supuesto; con múltiplos unidos, el P/E arrastra al P/FCF. */
export function setAssumption(s: ScenarioInputs, c: CaseId, key: keyof ScenarioCase, value: number): ScenarioInputs {
  const shared = key === 'pe' && !usesSeparateMultiples(s);
  return { ...s, [c]: { ...s[c], [key]: value, ...(shared ? { pfcf: value } : {}) } };
}

export function scenarioValue(rps: number | null, c: ScenarioCase, years: number, returnPct: number, price?: number | null): ScenarioResult {
  if (!rps || rps <= 0 || !(years >= 1) || !(returnPct > -100) || c.growthPct <= -100) return { byEarnings: null, byFcf: null, fcfFlows: null, fcfExit: null, value: null, upsidePct: null };
  // Ingresos por acción del año t, a valor de hoy.
  const pv = (t: number) => rps * ((1 + c.growthPct / 100) / (1 + returnPct / 100)) ** t;
  const exit = (marginPct: number, multiple: number) => (marginPct > 0 && multiple > 0 ? pv(years) * (marginPct / 100) * multiple : null);
  const earnings = exit(c.netMarginPct, c.pe);
  const byEarnings = earnings === null ? null : r2(earnings);
  const fcfExit = exit(c.fcfMarginPct, c.pfcf);
  let fcfFlows: number | null = null;
  if (fcfExit !== null) {
    fcfFlows = 0;
    for (let t = 1; t <= years; t++) fcfFlows += pv(t) * (c.fcfMarginPct / 100);
  }
  const byFcf = fcfExit === null || fcfFlows === null ? null : r2(fcfExit + fcfFlows);
  const vals = [byEarnings, byFcf].filter((v): v is number => v !== null);
  const value = vals.length ? r2(vals.reduce((x, y) => x + y, 0) / vals.length) : null;
  return { byEarnings, byFcf, fcfFlows: fcfFlows === null ? null : r2(fcfFlows), fcfExit: fcfExit === null ? null : r2(fcfExit), value, upsidePct: value !== null && price && price > 0 ? r2((value / price - 1) * 100) : null };
}
