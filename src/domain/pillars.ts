import type { QualityData } from './types';

/** Los 8 pilares de Everything Money: un filtro rápido, no una recomendación. */

export type PillarStatus = 'PASS' | 'FAIL' | 'NO_DATA';

export interface Pillar {
  id: 'pe5' | 'roic5' | 'shares' | 'fcfGrowth' | 'incomeGrowth' | 'revenueGrowth' | 'debt' | 'pfcf5';
  name: string;
  rule: string;
  status: PillarStatus;
  detail: string;
}

export const MAX_MULTIPLE = 22.5;
export const MIN_ROIC = 9;
export const MAX_DEBT_YEARS = 5;

const f1 = (n: number) => n.toLocaleString('es-ES', { maximumFractionDigits: 1, useGrouping: 'always' } as Intl.NumberFormatOptions);
/** Dos decimales en los valores con límite: con uno, 4,96 se leería como 5 y parecería contradecir la regla. */
const f2 = (n: number) => n.toLocaleString('es-ES', { maximumFractionDigits: 2, useGrouping: 'always' } as Intl.NumberFormatOptions);
const mill = (n: number) => `${f1(n / 1e6)} M`;

/** ¿Se pueden combinar el precio y los importes del balance? Solo si están en la misma moneda. */
export function sameCurrency(quote: string | undefined, statements: string | undefined): boolean {
  return (quote ?? 'USD') === (statements ?? 'USD');
}

export function evaluatePillars(q: QualityData, price: number | null | undefined, currency: { quote?: string; statements?: string } = {}): Pillar[] {
  const comparable = sameCurrency(currency.quote, currency.statements);
  const marketCap = comparable && price && price > 0 && q.sharesOutstanding ? price * q.sharesOutstanding : undefined;
  const noPrice = comparable ? 'Sin datos suficientes' : `El balance está en ${currency.statements} y la cotización en ${currency.quote ?? 'USD'}`;

  const multiple = (id: 'pe5' | 'pfcf5', name: string, avg: number | undefined): Pillar => {
    const base = { id, name, rule: `Menos de ${f1(MAX_MULTIPLE)}` };
    if (avg !== undefined && avg <= 0) return { ...base, status: 'FAIL', detail: 'Promedio de 5 años negativo' };
    if (marketCap === undefined || avg === undefined) return { ...base, status: 'NO_DATA', detail: noPrice };
    const m = marketCap / avg;
    return { ...base, status: m < MAX_MULTIPLE ? 'PASS' : 'FAIL', detail: `${f2(m)}×` };
  };
  const growing = (id: 'fcfGrowth' | 'incomeGrowth', name: string, now: number | undefined, then: number | undefined): Pillar => {
    const base = { id, name, rule: 'Mayor que hace 5 años' };
    if (now === undefined || then === undefined) return { ...base, status: 'NO_DATA', detail: 'Sin datos suficientes' };
    return { ...base, status: now > then ? 'PASS' : 'FAIL', detail: `${mill(then)} → ${mill(now)}` };
  };
  const check = (id: Pillar['id'], name: string, rule: string, value: number | undefined, pass: (v: number) => boolean, detail: (v: number) => string, missing = 'Sin datos suficientes'): Pillar =>
    value === undefined ? { id, name, rule, status: 'NO_DATA', detail: missing } : { id, name, rule, status: pass(value) ? 'PASS' : 'FAIL', detail: detail(value) };

  const debt = (): Pillar => {
    const base = { id: 'debt' as const, name: 'Deuda a largo plazo / FCF de 5 años', rule: `Menos de ${MAX_DEBT_YEARS} años de FCF` };
    if (q.longTermDebt === undefined || q.fcf5y === undefined) return { ...base, status: 'NO_DATA', detail: 'Sin datos suficientes' };
    if (q.longTermDebt === 0) return { ...base, status: 'PASS', detail: 'Sin deuda a largo plazo' };
    if (q.fcf5y <= 0) return { ...base, status: 'FAIL', detail: 'FCF promedio negativo' };
    const years = q.longTermDebt / q.fcf5y;
    return { ...base, status: years < MAX_DEBT_YEARS ? 'PASS' : 'FAIL', detail: `${f2(years)} años` };
  };

  return [
    multiple('pe5', 'P/E con ganancia de 5 años', q.netIncome5y),
    check('roic5', 'ROIC de 5 años', `Más de ${MIN_ROIC} %`, q.roic5y, (v) => v > MIN_ROIC, (v) => `${f2(v)} %`),
    check('shares', 'Acciones en circulación', 'Menos que hace 5 años', q.sharesChange5yPct, (v) => v < 0, (v) => `${v > 0 ? '+' : ''}${f2(v)} %`, 'Sin datos, o hubo un split o emisión grande que impide comparar'),
    growing('fcfGrowth', 'Flujo de caja libre', q.fcfTtm, q.fcf5yAgo),
    growing('incomeGrowth', 'Ganancia neta', q.netIncomeTtm, q.netIncome5yAgo),
    check('revenueGrowth', 'Ingresos', 'Mayores que hace 5 años', q.revenueGrowth5y, (v) => v > 0, (v) => `${f2(v)} % anual`),
    debt(),
    multiple('pfcf5', 'Precio / FCF de 5 años', q.fcf5y),
  ];
}

export function pillarScore(pillars: Pillar[]): { passed: number; known: number } {
  return { passed: pillars.filter((p) => p.status === 'PASS').length, known: pillars.filter((p) => p.status !== 'NO_DATA').length };
}
