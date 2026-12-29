import { beforeEach, describe, expect, it, vi } from 'vitest';
import { providerQuota, quotaStatus, recordCall } from './quota';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
beforeEach(() => store.clear());

const at = (s: string) => Date.parse(s);
const now = at('2026-03-10T15:00:00Z');

describe('cupo diario de las APIs', () => {
  it('utc-day: cuenta desde la medianoche UTC y reinicia todo junto', () => {
    const q = quotaStatus({ perDay: 800, dailyReset: 'utc-day' }, [at('2026-03-09T23:59:00Z'), at('2026-03-10T00:00:00Z'), at('2026-03-10T14:00:00Z')], now);
    const reset = at('2026-03-11T00:00:00Z');
    expect(q).toEqual({ used: 2, limit: 800, remaining: 798, exact: true, nextResetAt: reset, fullResetAt: reset });
  });

  it('rolling-24h: cada llamada se libera 24 h después', () => {
    const q = quotaStatus({ perDay: 25, dailyReset: 'rolling-24h' }, [at('2026-03-09T15:00:00Z'), at('2026-03-09T20:00:00Z'), at('2026-03-10T14:00:00Z')], now);
    expect(q).toEqual({ used: 2, limit: 25, remaining: 23, exact: false, nextResetAt: at('2026-03-10T20:00:00Z'), fullResetAt: at('2026-03-11T14:00:00Z') });
  });

  it('rolling-24h: con el límite superado espera a que venza el excedente', () => {
    const calls = [at('2026-03-10T10:00:00Z'), at('2026-03-10T11:00:00Z'), at('2026-03-10T12:00:00Z')];
    expect(quotaStatus({ perDay: 2, dailyReset: 'rolling-24h' }, calls, now)).toMatchObject({ remaining: 0, nextResetAt: at('2026-03-11T11:00:00Z') });
  });

  it('sin uso no hay reinicio pendiente y sin límite diario no hay cupo', () => {
    expect(quotaStatus({ perDay: 25, dailyReset: 'rolling-24h' }, [], now)).toMatchObject({ used: 0, nextResetAt: null, fullResetAt: null });
    expect(quotaStatus({ perDay: null }, [now], now)).toBeNull();
  });

  it('registra las llamadas, descarta las viejas y tolera datos dañados', () => {
    store.set('calls:alphavantage', 'roto');
    recordCall('alphavantage', now - 25 * 3600_000);
    recordCall('alphavantage', now - 1000);
    recordCall('alphavantage', now);
    expect(JSON.parse(store.get('calls:alphavantage')!)).toHaveLength(2);
    expect(providerQuota('alphavantage', now)?.used).toBe(2);
    recordCall('finnhub', now);
    expect(store.has('calls:finnhub')).toBe(false);
  });
});
