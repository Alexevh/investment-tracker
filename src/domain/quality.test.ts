import { describe, expect, it } from 'vitest';
import { fundamentalsSchema } from '../services/backup/backupSchema';
import { effectiveQuality, qualityChecks, qualityFromStatements } from './quality';

/** n trimestres hacia atrás desde 2026-09-30, del más nuevo al más viejo. */
const quarters = (n: number, make: (i: number) => Record<string, unknown>) =>
  Array.from({ length: n }, (_, i) => ({ fiscalDateEnding: new Date(Date.UTC(2026, 9 - 3 * i, 0)).toISOString().slice(0, 10), ...make(i) }));
const status = (cs: ReturnType<typeof qualityChecks>, id: string) => cs.find((c) => c.id === id)?.status;

describe('métricas desde estados contables', () => {
  it('suma 12 meses, promedia 5 años y descuenta el capex con cualquier signo', () => {
    const q = qualityFromStatements({
      cashFlow: { quarterlyReports: quarters(20, (i) => ({ operatingCashflow: i < 4 ? '30' : '15', capitalExpenditures: i % 2 ? '-5' : '5', netIncome: '20', dividendPayout: '4' })) },
    });
    expect(q).toEqual({ netIncomeTtm: 80, netIncome5y: 80, fcfTtm: 100, fcf5y: (100 + 160) / 5, dividendsTtm: 16, dividends5y: 16 });
  });

  it('ROIC, márgenes, crecimiento y goodwill', () => {
    const q = qualityFromStatements({
      income: { quarterlyReports: quarters(44, (i) => ({ totalRevenue: String(100 * 1.1 ** (-i / 4)), grossProfit: '40', netIncome: '10', operatingIncome: '20', incomeBeforeTax: '20', incomeTaxExpense: '5' })) },
      balance: { quarterlyReports: quarters(21, (i) => ({ totalShareholderEquity: '300', shortLongTermDebtTotal: '100', goodwill: i === 0 ? '150' : '50' })) },
    });
    expect(q.roicTtm).toBeCloseTo(15, 6); // 80 × 0,75 / 400
    expect(q.roic5y).toBeCloseTo(15, 6);
    expect(q.revenueGrowth3y).toBeCloseTo(10, 1);
    expect(q.revenueGrowth10y).toBeCloseTo(10, 1);
    expect(q.goodwillChangePct).toBeGreaterThan(25);
  });

  it('no inventa datos si falta un trimestre o un valor', () => {
    const rows = quarters(21, () => ({ operatingCashflow: '30', capitalExpenditures: '5', netIncome: '20' }));
    const gap = qualityFromStatements({ cashFlow: { quarterlyReports: rows.filter((_, i) => i !== 2) } });
    expect(gap.netIncomeTtm).toBeUndefined();
    const none = qualityFromStatements({ cashFlow: { quarterlyReports: rows.map((r, i) => (i === 1 ? { ...r, capitalExpenditures: 'None' } : r)) } });
    expect(none.fcfTtm).toBeUndefined();
    expect(none.netIncomeTtm).toBe(80);
    expect(qualityFromStatements({})).toEqual({});
  });
});

describe('alertas de calidad', () => {
  it('marca saltos de ganancia, ganancia sin caja y freno del crecimiento', () => {
    const cs = qualityChecks({ netIncomeTtm: 1000, netIncome5y: 200, fcfTtm: 110, fcf5y: 100, revenueGrowth3y: 2, revenueGrowth5y: 5, revenueGrowth10y: 9 }, {});
    expect(status(cs, 'earnings')).toBe('WARN');
    expect(status(cs, 'fcf')).toBe('OK');
    expect(status(cs, 'cashConversion')).toBe('WARN');
    expect(status(cs, 'growth')).toBe('WARN');
    expect(status(cs, 'roic')).toBe('NO_DATA');
  });

  it('dividendos: umbral del 50 %, sin cobertura, FCF negativo y sin dividendo', () => {
    const d = (dividendPerShare: number, fcfPerShare?: number) => status(qualityChecks({}, { dividendPerShare, fcfPerShare }), 'dividend');
    expect(d(4, 10)).toBe('OK');
    expect(d(6, 10)).toBe('WARN');
    expect(d(1, -1)).toBe('WARN');
    expect(d(0)).toBe('OK');
    expect(d(1)).toBe('NO_DATA');
  });

  it('adquisiciones: alerta solo si además crece poco', () => {
    expect(status(qualityChecks({ goodwillChangePct: 30, revenueGrowth5y: 2 }, {}), 'acquisitions')).toBe('WARN');
    expect(status(qualityChecks({ goodwillChangePct: 30, revenueGrowth5y: 15 }, {}), 'acquisitions')).toBe('OK');
  });

  it('REITs: omite lo que distorsiona la depreciación', () => {
    expect(qualityChecks({}, {}, { reit: true }).map((c) => c.id)).toEqual(['growth', 'grossMargin']);
  });

  it('no mezcla fuentes dentro de una misma comparación', () => {
    const q = effectiveQuality({ quality: { roicTtm: 10, roic5y: 12, grossMarginTtm: 40 }, statements: { data: { roicTtm: 30, grossMarginTtm: 41 }, fetchedAt: '' } });
    expect(q).toEqual({ roicTtm: 10, roic5y: 12, grossMarginTtm: 41 });
  });

  it('el backup conserva las métricas y acepta copias anteriores sin ellas', () => {
    const old = { ticker: 'KO', fetched: {}, overrides: {}, updatedAt: '2026-01-01T00:00:00Z' };
    expect(fundamentalsSchema.parse(old).statements).toBeUndefined();
    const statements = { data: { roicTtm: 12 }, fetchedAt: '2026-01-01T00:00:00Z' };
    expect(fundamentalsSchema.parse({ ...old, statements }).statements?.data.roicTtm).toBe(12);
  });
});
