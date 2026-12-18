import { describe, expect, it } from 'vitest';
import { analyzeIntrinsic, cagrPct, dcfValue, effectiveFundamentals, grahamValue, lynchValue, median, pabraiValue, verdictFor } from './intrinsic';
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
