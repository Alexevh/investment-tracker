import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });

const { getSettings, saveSettings } = await import('../../db/repositories');
const { parseVixCsv, refreshSentiment, useSentiment } = await import('./sentimentService');
const { resetRateLimiter } = await import('../quotes/quoteService');

const day = (i: number) => new Date(Date.UTC(2026, 11, 31) - i * 86_400_000).toISOString().slice(0, 10);
const calls: string[] = [];
let reject = false;
vi.stubGlobal('fetch', async (url: string) => {
  calls.push(url);
  if (url.includes('finance-vix')) return new Response('DATE,OPEN,HIGH,LOW,CLOSE\n' + Array.from({ length: 400 }, (_, i) => `${day(400 - i)},1,1,1,${16 + Math.sin(i)}`).join('\n'));
  if (reject) return new Response(JSON.stringify({ status: 'error', code: 401, message: 'clave mala' }));
  return new Response(JSON.stringify({ status: 'ok', values: Array.from({ length: 400 }, (_, i) => ({ datetime: day(i - 1), close: String(100 + Math.sin(i)) })) }));
});
const setKey = async (apiKey: string) => {
  const s = await getSettings();
  await saveSettings({ ...s, providers: s.providers.map((p) => (p.id === 'twelvedata' ? { ...p, enabled: true, apiKey } : p)) });
};
const at = (s: string) => new Date(s);

beforeEach(() => {
  calls.length = 0;
  resetRateLimiter();
});

describe('servicio de sentimiento', () => {
  it('sin clave de Twelve Data solo trae el VIX', async () => {
    await refreshSentiment(at('2027-01-01T15:00:00Z'));
    expect(calls).toHaveLength(1);
    expect(Object.keys(useSentiment.getState().signals)).toEqual(['volatility']);
  });
  it('un error de clave se muestra, no se repite enseguida y se reintenta al cambiarla', async () => {
    reject = true;
    await setKey('mala');
    await refreshSentiment(at('2027-01-01T15:01:00Z'));
    expect(useSentiment.getState().errors.prices).toBe('clave mala');
    const n = calls.length;
    await refreshSentiment(at('2027-01-01T15:02:00Z'));
    expect(calls).toHaveLength(n);
    reject = false;
    await setKey('buena');
    await Promise.all([refreshSentiment(at('2027-01-01T15:03:00Z')), refreshSentiment(at('2027-01-01T15:03:00Z'))]);
    expect(calls).toHaveLength(n + 3);
    expect(useSentiment.getState().errors.prices).toBeUndefined();
    // El mock incluye el 01/01 (rueda no cerrada): no se usa.
    expect(useSentiment.getState().signals.momentum!.date).toBe('2026-12-31');
  });
  it('no vuelve a consultar precios hasta que cierra otra rueda', async () => {
    await refreshSentiment(at('2027-01-04T16:00:00Z'));
    expect(calls.filter((u) => u.includes('twelvedata'))).toHaveLength(0);
    await refreshSentiment(at('2027-01-04T21:30:00Z'));
    expect(calls.filter((u) => u.includes('twelvedata'))).toHaveLength(3);
  });
  it('detecta un cambio de formato del archivo del VIX', () => {
    expect(() => parseVixCsv('<html>')).toThrow('formato');
    expect(parseVixCsv('DATE,OPEN,HIGH,LOW,CLOSE\n2026-12-30,15,17,15,16.82\n,,,,')).toEqual([{ date: '2026-12-30', close: 16.82 }]);
  });
});
