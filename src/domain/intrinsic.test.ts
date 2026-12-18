import { describe, expect, it } from 'vitest';
import { analyzeIntrinsic, cagrPct, dcfValue, ddmValue, effectiveFundamentals, grahamValue, isReit, lynchValue, median, pabraiValue, pffoValue, verdictFor } from './intrinsic';
import { DEFAULT_VALUATION as A } from './types';

describe('modelos de valor intrínseco', () => {
  it('Graham: BPA × (8,5 + 2g) × 4,4 / Y y número de Graham', () => {
    const r = grahamValue(5, 10, 5, 20);
    expect(r.value).toBeCloseTo(125.4, 6); // 5 × 28,5 × 4,4 / 5
    expect(r.extra?.[0].value).toBe('47,43'); // √(22,5 × 5 × 20)
    expect(grahamValue(-1, 10, 5).value).toBeNull();
    expect(grahamValue(5, -5, 5).value).toBeCloseTo((5 * 8.5 * 4.4) / 5, 6); // crecimiento negativo → 0
  });

  it('Lynch: P/E justo = crecimiento + rendimiento por dividendo', () => {
    const r = lynchValue(5, 10, 2, 100);
    expect(r.value).toBe(60);
    expect(r.extra?.find((e) => e.label.startsWith('Ratio'))?.value).toMatch(/^0,6 — caro/);
    expect(lynchValue(5, -3, 1, 100).value).toBeNull();
  });

  it('DCF sin crecimiento equivale a una perpetuidad (FCF / r)', () => {
    const r = dcfValue(1, 0, { ...A, discountRatePct: 10, terminalGrowthPct: 0 });
    expect(r.value).toBeCloseTo(10, 2);
    expect(dcfValue(1, 5, { ...A, discountRatePct: 2, terminalGrowthPct: 2.5 }).value).toBeNull();
  });

  it('Pabrai: g años 1–5, g/2 años 6–10, salida a múltiplo del FCF del año 10', () => {
    expect(pabraiValue(1, 0, { ...A, pabraiDiscountRatePct: 10, pabraiExitMultiple: 10 }).value).toBeCloseTo(10, 2);
    let cf = 2;
    let pv = 0;
    for (let t = 1; t <= 10; t++) {
      cf *= t <= 5 ? 1.12 : 1.06;
      pv += cf / 1.15 ** t;
    }
    pv += (cf * 10) / 1.15 ** 10;
    expect(pabraiValue(2, 12, A).value).toBeCloseTo(pv, 2);
  });

  it('precio objetivo = mediana; compra con margen de seguridad; veredicto', () => {
    const inputs = { eps: 5, bookValuePerShare: 20, fcfPerShare: 5, growthPct: 10, dividendPerShare: 2 };
    const an = analyzeIntrinsic(100, inputs, A);
    const vals = an.models.map((m) => m.value!).sort((a, b) => a - b);
    expect(an.validModels).toBe(4);
    expect(an.target).toBeCloseTo((vals[1] + vals[2]) / 2, 2);
    expect(an.buyBelow).toBeCloseTo(an.target! * 0.7, 2);
    expect(an.dividendYieldPct).toBe(2);
    expect(verdictFor(60, 100, 70)).toBe('ATTRACTIVE');
    expect(verdictFor(90, 100, 70)).toBe('UNDERVALUED');
    expect(verdictFor(105, 100, 70)).toBe('FAIR');
    expect(verdictFor(130, 100, 70)).toBe('EXPENSIVE');
    expect(analyzeIntrinsic(null, inputs, A).verdict).toBe('NO_DATA');
  });

  it('aplica el tope de crecimiento y prioriza las correcciones del usuario', () => {
    expect(analyzeIntrinsic(100, { eps: 5, growthPct: 50 }, A).growthUsedPct).toBe(20);
    const f = effectiveFundamentals({ fetched: { eps: 5, growthPct: 30 }, overrides: { growthPct: 8 } });
    expect(f).toEqual({ eps: 5, growthPct: 8 });
    expect(analyzeIntrinsic(100, {}, A).verdict).toBe('NO_DATA');
  });

  it('auxiliares: mediana y crecimiento compuesto', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(cagrPct(100, 161.051, 5)).toBe(10);
    expect(cagrPct(-1, 5, 5)).toBeNull();
  });
});

describe('REITs', () => {
  it('Gordon: D × (1 + g) / (r − g) y exige r > g', () => {
    expect(ddmValue(4, 3, 9).value).toBeCloseTo(68.67, 2); // 4 × 1,03 / 0,06
    expect(ddmValue(4, 9, 9).value).toBeNull();
    expect(ddmValue(0, 3, 9).value).toBeNull();
  });

  it('P/FFO: prioriza AFFO y avisa si el dividendo no está cubierto', () => {
    const r = pffoValue({ label: 'AFFO', value: 5 }, 15, 70, 5.5);
    expect(r.value).toBe(75);
    expect(r.name).toBe('Múltiplo P/AFFO');
    expect(r.extra?.find((e) => e.label.startsWith('Payout'))?.value).toContain('no está cubierto');
  });

  it('el análisis REIT usa FFO/AFFO y dividendos; Graham no aplica', () => {
    const inputs = { eps: 1.2, fcfPerShare: 0.5, ffoPerShare: 6, affoPerShare: 5, dividendPerShare: 4, growthPct: 3 };
    const an = analyzeIntrinsic(70, inputs, A, { reit: true });
    const byId = Object.fromEntries(an.models.map((m) => [m.id, m]));
    expect(an.reitCash).toEqual({ label: 'AFFO', value: 5 });
    expect(byId.pffo.value).toBe(75);
    expect(byId.ddm.value).toBeCloseTo(68.67, 2);
    expect(byId.lynch.value).toBeCloseTo(6 * (3 + 5.71), 2); // FFO × (g + 4/70)
    expect(byId.dcf.name).toBe('DCF sobre AFFO');
    expect(byId.dcf.value).toBeCloseTo(dcfValue(5, 3, A).value!, 6);
    expect(byId.graham.value).toBeNull();
    expect(byId.graham.reason).toMatch(/REITs/);
    // Lynch usa AFFO si no hay FFO
    expect(analyzeIntrinsic(70, { ...inputs, ffoPerShare: undefined }, A, { reit: true }).models.find((m) => m.id === 'lynch')?.name).toBe('Lynch (con AFFO)');
    expect(an.validModels).toBe(5);
    // Sin AFFO se usa FFO
    expect(analyzeIntrinsic(70, { ...inputs, affoPerShare: undefined }, A, { reit: true }).reitCash).toEqual({ label: 'FFO', value: 6 });
  });

  it('la clasificación del usuario prevalece sobre la detectada', () => {
    expect(isReit({ isReit: true })).toBe(true);
    expect(isReit({ isReit: true, isReitOverride: false })).toBe(false);
    expect(isReit({ isReitOverride: true })).toBe(true);
    expect(isReit(undefined)).toBe(false);
  });
});
