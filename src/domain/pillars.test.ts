import { describe, expect, it } from 'vitest';
import { fundamentalsSchema } from '../services/backup/backupSchema';
import { evaluatePillars, pillarScore } from './pillars';
import { qualityFromStatements } from './quality';
import { defaultScenario, revenuePerShare, scenarioValue, setAssumption, setSeparateMultiples, usesSeparateMultiples } from './scenarios';
import { DEFAULT_VALUATION as A, type QualityData } from './types';

const good: QualityData = { netIncome5y: 100, netIncomeTtm: 120, netIncome5yAgo: 80, fcf5y: 100, fcfTtm: 120, fcf5yAgo: 80, roic5y: 15, revenueGrowth5y: 6, sharesChange5yPct: -3, sharesOutstanding: 10, longTermDebt: 200 };
const by = (q: QualityData, price: number | null = 200, cur = {}) => Object.fromEntries(evaluatePillars(q, price, cur).map((p) => [p.id, p.status]));

describe('8 pilares', () => {
  it('cumple los 8 y respeta los límites estrictos', () => {
    expect(pillarScore(evaluatePillars(good, 200))).toEqual({ passed: 8, known: 8 });
    expect(by(good, 225).pe5).toBe('FAIL'); // exactamente 22,5×
    expect(by({ ...good, roic5y: 9 }).roic5).toBe('FAIL');
    expect(by({ ...good, longTermDebt: 500 }).debt).toBe('FAIL');
    expect(by({ ...good, sharesChange5yPct: 0 }).shares).toBe('FAIL');
  });

  it('promedios negativos no cumplen; sin deuda cumple aunque el FCF sea negativo', () => {
    const r = by({ ...good, netIncome5y: -1, fcf5y: -1 });
    expect([r.pe5, r.pfcf5, r.debt]).toEqual(['FAIL', 'FAIL', 'FAIL']);
    expect(by({ ...good, fcf5y: -1, longTermDebt: 0 }).debt).toBe('PASS');
  });

  it('sin datos no cuenta como incumplido, y no mezcla monedas', () => {
    expect(pillarScore(evaluatePillars({}, 200))).toEqual({ passed: 0, known: 0 });
    const r = by(good, 200, { quote: 'USD', statements: 'DKK' });
    expect([r.pe5, r.pfcf5, r.debt]).toEqual(['NO_DATA', 'NO_DATA', 'PASS']);
  });

  it('acciones: mide la variación y descarta splits sin ajustar', () => {
    const bal = (shares: (i: number) => number) => ({
      balance: { quarterlyReports: Array.from({ length: 21 }, (_, i) => ({ fiscalDateEnding: new Date(Date.UTC(2026, 9 - 3 * i, 0)).toISOString().slice(0, 10), commonStockSharesOutstanding: String(shares(i)), longTermDebt: '7' })) },
    });
    const q = qualityFromStatements(bal((i) => 90 + i / 2));
    expect(q.sharesChange5yPct).toBeCloseTo(-10, 6);
    expect(q.longTermDebt).toBe(7);
    expect(qualityFromStatements(bal((i) => (i < 8 ? 400 : 100))).sharesChange5yPct).toBeUndefined();
  });
});

describe('valor por escenarios', () => {
  const c = { growthPct: 10, netMarginPct: 20, fcfMarginPct: 10, pe: 15, pfcf: 15 };
  it('si el crecimiento iguala al retorno, el valor la venta es ingresos × margen × múltiplo y cada flujo, ingresos × margen', () => {
    expect(scenarioValue(100, c, 10, 10, 150)).toEqual({ byEarnings: 300, byFcf: 250, fcfFlows: 100, fcfExit: 150, value: 275, upsidePct: 83.33 });
  });

  it('por FCF reproduce el analizador de Everything Money (GOOG, 254,99 / 475 / 1.089)', () => {
    // Ingresos por acción calibrados con el escenario bajo; medio y alto verifican la fórmula.
    const fcf = (growthPct: number, m: number, k: number) => scenarioValue(36.867, { growthPct, netMarginPct: m, fcfMarginPct: m, pe: k, pfcf: k }, 10, 9.5).byFcf!;
    expect(fcf(7, 28, 20)).toBeCloseTo(254.99, 1);
    expect(Math.abs(fcf(12, 32, 23) / 475 - 1)).toBeLessThan(0.005);
    expect(Math.abs(fcf(20, 36, 26) / 1089 - 1)).toBeLessThan(0.005);
  });

  it('descuenta al retorno deseado y omite el método con margen negativo', () => {
    const r = scenarioValue(100, { ...c, growthPct: 0, fcfMarginPct: -5 }, 2, 10);
    expect(r.byEarnings).toBeCloseTo(300 / 1.21, 2);
    expect(r.byFcf).toBeNull();
    expect(r.value).toBe(r.byEarnings);
    expect(scenarioValue(null, c, 10, 10).value).toBeNull();
  });

  it('ingresos por acción: balance, o BPA ÷ margen si la moneda difiere', () => {
    const q = { revenueTtm: 1000, sharesOutstanding: 10, profitMarginTtm: 20 };
    expect(revenuePerShare(q, { eps: 5 })).toBe(100);
    expect(revenuePerShare(q, { eps: 5 }, { quote: 'USD', statements: 'DKK' })).toBe(25);
    expect(revenuePerShare({}, { eps: 5 })).toBeNull();
  });

  it('los sugeridos quedan ordenados bajo ≤ medio ≤ alto, también con cifras negativas', () => {
    for (const [g, m] of [[8, 20], [-4, -10], [60, 30]]) {
      const s = defaultScenario({ revenueGrowth5y: g, profitMargin5y: m }, {}, 100, A);
      for (const k of ['growthPct', 'netMarginPct', 'pe'] as const) {
        expect(s.low[k]).toBeLessThanOrEqual(s.mid[k]);
        expect(s.mid[k]).toBeLessThanOrEqual(s.high[k]);
      }
      expect(s.high.growthPct).toBeLessThanOrEqual(A.maxGrowthPct);
    }
  });

  it('múltiplos: unidos comparten valor, separados no, y unir toma el P/E', () => {
    const s = defaultScenario({}, {}, 100, A);
    expect(usesSeparateMultiples(s)).toBe(false);
    expect(setAssumption(s, 'mid', 'pe', 18).mid).toMatchObject({ pe: 18, pfcf: 18 });
    const sep = setAssumption(setSeparateMultiples(s, true), 'mid', 'pe', 18);
    expect(sep.mid).toMatchObject({ pe: 18, pfcf: 16 });
    expect(setSeparateMultiples(sep, false).mid.pfcf).toBe(18);
    // guardado antes de que existiera la opción, con valores distintos: se respeta
    expect(usesSeparateMultiples({ ...sep, separateMultiples: undefined })).toBe(true);
  });

  it('histórico a 1, 5 y 10 años', () => {
    const rows = (n: number, make: (i: number) => object) => ({ quarterlyReports: Array.from({ length: n }, (_, i) => ({ fiscalDateEnding: new Date(Date.UTC(2026, 9 - 3 * i, 0)).toISOString().slice(0, 10), ...make(i) })) });
    const q = qualityFromStatements({
      income: rows(44, (i) => ({ totalRevenue: '100', netIncome: i < 4 ? '30' : '10', operatingIncome: '20', incomeBeforeTax: '20', incomeTaxExpense: '5' })),
      cashFlow: rows(40, (i) => ({ operatingCashflow: i < 20 ? '25' : '15', capitalExpenditures: '5' })),
      balance: rows(41, () => ({ totalShareholderEquity: '300', shortLongTermDebtTotal: '100' })),
    });
    expect(q).toMatchObject({ revenueGrowth1y: 0, profitMarginTtm: 30, profitMargin5y: expect.closeTo(14, 6), profitMargin10y: expect.closeTo(12, 6), fcfMarginTtm: 20, fcfMargin5y: 20, fcfMargin10y: 15 });
    expect(q.roic10y).toBeCloseTo(15, 6);
  });

  it('el backup conserva los escenarios', () => {
    const scenario = defaultScenario({}, {}, 100, A);
    const row = { ticker: 'KO', fetched: {}, overrides: {}, updatedAt: '2026-01-01T00:00:00Z', scenario };
    expect(fundamentalsSchema.parse(row).scenario).toEqual(scenario);
  });
});
