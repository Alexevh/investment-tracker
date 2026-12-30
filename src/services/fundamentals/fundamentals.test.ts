import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../db/db';
import { mergeSettings, saveFundamentalOverrides, saveScenario } from '../../db/repositories';
import { effectiveFundamentals } from '../../domain/intrinsic';
import { isRevenueGrowthProxy, refreshEarningsDates, refreshFundamentals, refreshStatements } from './fundamentalsService';
import { resetRateLimiter } from '../quotes/quoteService';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });

// Respuestas con la forma real de cada API (Alpha Vantage verificada con la clave demo).
const responses: Record<string, unknown> = {
  'finnhub.io/api/v1/stock/profile2': { finnhubIndustry: 'Technology' },
  'finnhub.io/api/v1/stock/metric': { metric: { epsTTM: 6.5, bookValuePerShareQuarterly: 4.2, epsGrowth5Y: 12.3, currentDividendYieldTTM: 0.5, pfcfShareTTM: 25 } },
  'function=OVERVIEW': { Symbol: 'IBM', Industry: 'INFORMATION TECHNOLOGY SERVICES', Currency: 'USD', EPS: '11.72', BookValue: '37.6', DividendPerShare: '6.74', SharesOutstanding: '945121000' },
  'function=CASH_FLOW': { annualReports: [{ fiscalDateEnding: '2025-12-31', operatingCashflow: '13193000000', capitalExpenditures: '1091000000', netIncome: '10571000000', depreciationDepletionAndAmortization: '5021000000' }] },
  'function=EARNINGS': {
    annualEarnings: [
      { fiscalDateEnding: '2026-09-30', reportedEPS: '7.79' }, // ejercicio en curso: se descarta
      { fiscalDateEnding: '2025-12-31', reportedEPS: '11.57' },
      { fiscalDateEnding: '2024-12-31', reportedEPS: '10.33' },
      { fiscalDateEnding: '2023-12-31', reportedEPS: '9.61' },
      { fiscalDateEnding: '2022-12-31', reportedEPS: '9.12' },
      { fiscalDateEnding: '2021-12-31', reportedEPS: '9.97' },
      { fiscalDateEnding: '2020-12-31', reportedEPS: '8.67' },
    ],
  },
};
const fetchMock = vi.fn(async (url: string) => {
  const key = Object.keys(responses).find((k) => url.includes(k));
  return new Response(JSON.stringify(key ? responses[key] : {}), { status: 200 });
});
vi.stubGlobal('fetch', fetchMock);

const settings = (providers: { id: 'finnhub' | 'alphavantage'; enabled: boolean; apiKey: string }[]) => db.settings.put({ key: 'app', value: mergeSettings({ providers }) });

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  fetchMock.mockClear();
  resetRateLimiter();
});

describe('datos fundamentales', () => {
  it('Finnhub: toma BPA, valor libro, crecimiento y deriva FCF y dividendo del precio', async () => {
    await settings([{ id: 'finnhub', enabled: true, apiKey: 'k' }]);
    await db.quotes.put({ ticker: 'AAPL', price: 200, fetchedAt: new Date().toISOString(), provider: 'finnhub' });
    const f = await refreshFundamentals('aapl');
    expect(f?.fetched).toEqual({ eps: 6.5, bookValuePerShare: 4.2, growthPct: 12.3, dividendPerShare: 1, fcfPerShare: 8 });
    expect(f?.sources.fcfPerShare).toContain('pfcfShareTTM');
    expect(f?.isReit).toBe(false); // industria Technology
    expect(fetchMock).toHaveBeenCalledTimes(2); // métricas + perfil
  });

  it('Alpha Vantage: FCF = flujo operativo − capex y crecimiento compuesto del BPA de ejercicios completos', async () => {
    await settings([{ id: 'alphavantage', enabled: true, apiKey: 'k' }]);
    const f = await refreshFundamentals('IBM');
    expect(f?.fetched.eps).toBe(11.72);
    expect(f?.fetched.fcfPerShare).toBeCloseTo((13193000000 - 1091000000) / 945121000, 6);
    // 2020 (8,67) → 2025 (11,57) en 5 años
    expect(f?.fetched.growthPct).toBeCloseTo(((11.57 / 8.67) ** (1 / 5) - 1) * 100, 1);
    expect(f?.currency).toBe('USD');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('no reconsulta durante 7 días y una actualización no borra las correcciones del usuario', async () => {
    await settings([{ id: 'alphavantage', enabled: true, apiKey: 'k' }]);
    await refreshFundamentals('IBM');
    await saveFundamentalOverrides('IBM', { growthPct: 4 });
    fetchMock.mockClear();
    resetRateLimiter();
    await refreshFundamentals('IBM');
    expect(fetchMock).not.toHaveBeenCalled();
    const f = await refreshFundamentals('IBM', { force: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(effectiveFundamentals(f!).growthPct).toBe(4);
    expect(f?.fetched.growthPct).toBeGreaterThan(5);
  });

  it('sin proveedor configurado devuelve null y no consulta', async () => {
    await settings([]);
    expect(await refreshFundamentals('IBM')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('prioridad de Finnhub sobre Alpha Vantage', () => {
  const PREMIUM = { Information: 'Thank you for using Alpha Vantage! This is a premium endpoint.' };
  const both = () =>
    settings([
      { id: 'alphavantage', enabled: true, apiKey: 'k' },
      { id: 'finnhub', enabled: true, apiKey: 'k' },
    ]);
  const avCalls = () => fetchMock.mock.calls.filter(([u]) => u.includes('alphavantage'));
  const METRIC = 'finnhub.io/api/v1/stock/metric';
  const withResponses = async (r: Record<string, unknown>, fn: () => Promise<void>) => {
    const saved = { ...responses };
    Object.assign(responses, r);
    try {
      await fn();
    } finally {
      Object.assign(responses, saved);
    }
  };

  it('sin crecimiento del BPA ni dividendo usa el de ingresos y no consulta Alpha Vantage', () =>
    withResponses({ [METRIC]: { metric: { epsTTM: 0.5, revenueGrowth5Y: 30 } } }, async () => {
      await both();
      // quedó incompleto hace un momento por el error de Alpha Vantage: se reintenta sin esperar 7 días
      await db.fundamentals.put({ ticker: 'SOFI', fetched: { eps: 0.5 }, sources: { eps: 'Finnhub (epsTTM)' }, overrides: {}, fetchedAt: new Date().toISOString(), fetchError: 'Alpha Vantage: premium', updatedAt: '' });
      const f = await refreshFundamentals('SOFI');
      expect(f?.fetched).toEqual({ eps: 0.5, growthPct: 30 });
      expect(isRevenueGrowthProxy(f!)).toBe(true);
      expect(f?.fetchError).toBeUndefined();
      expect(avCalls()).toHaveLength(0);
    }));

  it('limpia el error viejo de Alpha Vantage aunque el crecimiento esté, y solo una vez', () =>
    withResponses({ [METRIC]: { metric: { epsTTM: 0.22, epsGrowth5Y: -6.89 } } }, async () => {
      await both();
      await db.fundamentals.put({ ticker: 'PVL', fetched: { eps: 0.22, growthPct: -6.89 }, sources: { eps: 'Finnhub (epsTTM)' }, overrides: {}, isReit: false, fetchedAt: new Date().toISOString(), fetchError: 'Alpha Vantage: premium', updatedAt: '' });
      const f = await refreshFundamentals('PVL');
      expect(f?.fetchError).toBeUndefined();
      expect(f?.fetched).toEqual({ eps: 0.22, growthPct: -6.89 });
      expect(avCalls()).toHaveLength(0);
      fetchMock.mockClear();
      await refreshFundamentals('PVL');
      expect(fetchMock).not.toHaveBeenCalled();
    }));

  it('en un REIT solo pide a Alpha Vantage lo necesario para el FFO', () =>
    withResponses({ 'finnhub.io/api/v1/stock/profile2': { finnhubIndustry: 'Real Estate' } }, async () => {
      await both();
      const f = await refreshFundamentals('O');
      expect(f?.fetched.eps).toBe(6.5); // Finnhub
      expect(f?.fetched.ffoPerShare).toBeGreaterThan(0);
      expect(avCalls()).toHaveLength(2);
    }));

  it('si falla una llamada de Alpha Vantage conserva las otras y el dato anterior', () =>
    withResponses({}, async () => {
      await settings([{ id: 'alphavantage', enabled: true, apiKey: 'k' }]);
      const before = await refreshFundamentals('IBM');
      responses['function=EARNINGS'] = PREMIUM;
      resetRateLimiter();
      const f = await refreshFundamentals('IBM', { force: true });
      expect(f?.fetched).toEqual(before?.fetched);
      expect(f?.fetchError).toContain('premium');
    }));
});

describe('REITs', () => {
  it('detecta REITs por la industria y aproxima el FFO = beneficio neto + depreciación', async () => {
    await settings([{ id: 'alphavantage', enabled: true, apiKey: 'k' }]);
    const ibm = await refreshFundamentals('IBM');
    expect(ibm?.isReit).toBe(false);
    expect(ibm?.fetched.ffoPerShare).toBeCloseTo((10571000000 + 5021000000) / 945121000, 6);
    responses['function=OVERVIEW'] = { ...(responses['function=OVERVIEW'] as object), Symbol: 'O', Industry: 'REIT - RETAIL' };
    resetRateLimiter();
    const o = await refreshFundamentals('O');
    expect(o?.isReit).toBe(true);
    expect(o?.sources.isReit).toContain('REIT - RETAIL');
    // la elección del usuario se conserva al actualizar
    await saveFundamentalOverrides('O', {}, false);
    resetRateLimiter();
    const again = await refreshFundamentals('O', { force: true });
    expect(again?.isReit).toBe(true);
    expect(again?.isReitOverride).toBe(false);
  });
});

describe('estados contables (a demanda)', () => {
  const q = (make: object) => ({ quarterlyReports: Array.from({ length: 20 }, (_, i) => ({ fiscalDateEnding: new Date(Date.UTC(2026, 9 - 3 * i, 0)).toISOString().slice(0, 10), ...make })) });

  it('guarda las métricas, y ni una actualización ni las correcciones las borran', async () => {
    responses['function=INCOME_STATEMENT'] = q({ totalRevenue: '100', netIncome: '10', grossProfit: '50' });
    responses['function=BALANCE_SHEET'] = q({ totalShareholderEquity: '100' });
    await settings([{ id: 'alphavantage', enabled: true, apiKey: 'k' }]);
    const f = await refreshStatements('ibm', { gapMs: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(f.statements?.data).toMatchObject({ profitMarginTtm: 10, grossMargin5y: 50, netIncomeTtm: 40 });
    const k = { growthPct: 1, netMarginPct: 1, fcfMarginPct: 1, pe: 1, pfcf: 1 };
    const scenario = { years: 5, returnPct: 10, low: k, mid: k, high: k };
    await expect(saveScenario('IBM', { ...scenario, years: 0 })).rejects.toThrow(/años/);
    await saveScenario('IBM', scenario);
    resetRateLimiter();
    await refreshFundamentals('IBM', { force: true });
    const after = await saveFundamentalOverrides('IBM', { eps: 1 });
    expect(f.statements?.quarter).toBe('2026-09-30');
    expect(after.statements).toEqual(f.statements);
    expect(after.scenario).toEqual(scenario);
    expect(after.fetched.eps).toBe(11.72);
  });

  it('guarda la fecha de los próximos resultados, no la repite y sobrevive a otras actualizaciones', async () => {
    const next = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
    responses['calendar/earnings'] = { earningsCalendar: [{ date: next, symbol: 'AAPL' }] };
    await settings([{ id: 'finnhub', enabled: true, apiKey: 'k' }]);
    await refreshEarningsDates('aapl');
    await refreshEarningsDates('AAPL');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await refreshFundamentals('AAPL', { force: true });
    expect((await db.fundamentals.get('AAPL'))?.earnings?.next).toBe(next);
  });

  it('sin clave de Alpha Vantage avisa y no consulta; si una llamada falla conserva lo anterior', async () => {
    await settings([{ id: 'finnhub', enabled: true, apiKey: 'k' }]);
    await expect(refreshStatements('IBM', { gapMs: 0 })).rejects.toThrow(/Alpha Vantage/);
    expect(fetchMock).not.toHaveBeenCalled();
    await settings([{ id: 'alphavantage', enabled: true, apiKey: 'k' }]);
    const ok = await refreshStatements('IBM', { gapMs: 0 });
    resetRateLimiter();
    responses['function=BALANCE_SHEET'] = { Information: 'rate limit' };
    await expect(refreshStatements('IBM', { gapMs: 0 })).rejects.toThrow('rate limit');
    expect((await db.fundamentals.get('IBM'))?.statements).toEqual(ok.statements);
  });
});
