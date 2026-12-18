import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../db/db';
import { getSettings, mergeSettings } from '../../db/repositories';
import { refreshQuotes } from './quoteService';

// localStorage mínimo para el contador diario de llamadas (entorno node).
const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });

const fetchMock = vi.fn(async () => new Response(JSON.stringify({ c: 100, t: 1_800_000_000, pc: 99, d: 1, dp: 1 }), { status: 200 }));
vi.stubGlobal('fetch', fetchMock);

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  await db.settings.put({ key: 'app', value: mergeSettings({ providers: [{ id: 'finnhub', enabled: true, apiKey: 'k' }] }) });
  fetchMock.mockClear();
});

describe('política de consulta online (cada 2 h o al agregar una posición)', () => {
  it('no consulta si la cotización tiene menos de 2 horas', async () => {
    await db.quotes.put({ ticker: 'KO', price: 70, fetchedAt: hoursAgo(1.5), provider: 'finnhub' });
    const r = await refreshQuotes(['KO']);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(r.skipped).toEqual(['KO']);
  });

  it('consulta si la cotización tiene más de 2 horas o no existe', async () => {
    await db.quotes.put({ ticker: 'KO', price: 70, fetchedAt: hoursAgo(2.1), provider: 'finnhub' });
    const r = await refreshQuotes(['KO', 'AAPL']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(r.updated).toEqual(['AAPL', 'KO']);
  });

  it('al agregar una posición (force) consulta aunque la cotización sea reciente', async () => {
    await db.quotes.put({ ticker: 'KO', price: 70, fetchedAt: hoursAgo(0.1), provider: 'finnhub' });
    await refreshQuotes(['KO'], { force: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('migra configuraciones viejas de 15 min a 2 h', async () => {
    await db.settings.put({ key: 'app', value: { reportingCurrency: 'USD', providers: [], autoRefreshMinutes: 15, cacheTtlMinutes: 5, staleAfterMinutes: 60 } });
    const s = await getSettings();
    expect(s.autoRefreshMinutes).toBe(120);
    expect(s.staleAfterMinutes).toBe(180);
  });
});
