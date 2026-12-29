import { describe, expect, it } from 'vitest';
import type { Ledger } from '../domain/ledger';
import { hubSummary } from './summary';

const income = (amount?: number) => ({ goals: amount ? { 2026: { amount, currency: 'USD' } } : undefined, fx: { reporting: 'USD', rates: {} }, today: '2026-12-29' });

describe('resumen para Personal Hub', () => {
  it('publica actividad sin importes ni tickers', () => {
    const ledger = {
      trades: [
        { id: 't1', side: 'BUY', date: '2026-12-01', ticker: 'ACME', price: 987.65, quantity: 4321 },
        { id: 't2', side: 'SELL', date: '2026-12-02', ticker: 'ACME', price: 1, quantity: 1 },
        { id: 't3', side: 'BUY', date: '2026-12-18', ticker: 'ACME', origin: { kind: 'OPTION_ASSIGNMENT', optionId: 'o2' } },
      ],
      options: [
        { id: 'o1', underlying: 'ACME', status: 'OPEN', openDate: '2026-12-03' },
        { id: 'o2', underlying: 'ACME', status: 'ASSIGNED', openDate: '2026-12-04', closeDate: '2026-12-18' },
      ],
      dividends: [{ id: 'd1', ticker: 'ACME', payDate: '2026-12-10', netAmount: 987.65 }],
      cashMovements: [{ id: 'c1', type: 'DEPOSIT', date: '2026-12-11', amount: 987.65 }],
    } as unknown as Ledger;
    const s = hubSummary(ledger, { positions: 1, watchlist: 2 }, income());
    expect(s.recentEvents?.map((e) => e.id)).toEqual(['op-t1', 'op-t2', 'opcion-o1', 'opcion-o2', 'opcion-cierre-o2', 'dividendo-d1', 'efectivo-c1']);
    expect(s.stats).toEqual({ 'Posiciones abiertas': 1, 'Opciones abiertas': 1, 'En seguimiento': 2 });
    expect(JSON.stringify(s)).not.toMatch(/ACME|987|4321/);
  });

  it('avisa la meta de ingresos cumplida, sin importes', () => {
    const ledger = { trades: [], options: [], cashMovements: [], dividends: [{ id: 'd1', ticker: 'ACME', payDate: '2026-12-10', netAmount: 987.65, currency: 'USD' }] } as unknown as Ledger;
    const marks = (goal: number) => hubSummary(ledger, { positions: 1, watchlist: 0 }, income(goal)).recentEvents?.filter((e) => e.category === 'hito');
    expect(marks(987)).toEqual([{ id: 'meta-ingresos-2026', date: '2026-12-10', description: 'Meta de ingresos de 2026 cumplida', category: 'hito' }]);
    expect(marks(988)).toEqual([]);
  });
});
