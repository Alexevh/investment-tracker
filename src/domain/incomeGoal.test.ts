import { describe, expect, it } from 'vitest';
import type { IncomeItem } from './income';
import { incomeGoalFor, incomeGoalProgress } from './incomeGoal';

const fx = { reporting: 'USD', rates: { EUR: { rate: 0.5, date: '2027-01-01', source: 'manual' } } };
const item = (date: string, amount: number, currency = 'USD') => ({ date, year: Number(date.slice(0, 4)), amount, currency }) as IncomeItem;
const usd = (amount: number) => ({ amount, currency: 'USD' });

describe('meta anual de ingresos', () => {
  it('cada año hereda la última meta definida; 0 la quita', () => {
    const goals = { 2027: usd(1000), 2029: usd(0) };
    expect([2026, 2027, 2028, 2029, 2030].map((y) => incomeGoalFor(goals, y)?.amount ?? null)).toEqual([null, 1000, 1000, null, null]);
    expect(incomeGoalFor(undefined, 2027)).toBeNull();
  });

  it('suma solo el año, hasta hoy, y convierte monedas', () => {
    const items = [item('2026-12-30', 900), item('2027-02-01', 300), item('2027-03-01', 100, 'EUR'), item('2027-04-01', 50, 'JPY'), item('2027-09-01', 900)];
    expect(incomeGoalProgress(items, { 2027: usd(500) }, 2027, fx, '2027-06-01')).toEqual({ net: 500, target: 500, metOn: '2027-03-01' });
    expect(incomeGoalProgress(items, { 2027: { amount: 300, currency: 'EUR' } }, 2027, fx, '2027-06-01')).toMatchObject({ target: 600, metOn: null });
    expect(incomeGoalProgress(items, undefined, 2027, fx, '2027-06-01')).toEqual({ net: 500, target: null, metOn: null });
  });

  it('una recompra que baja del total la vuelve a abrir, y la comisión del mismo día cuenta', () => {
    const items = [item('2027-02-01', 500), item('2027-02-01', -1), item('2027-03-01', 10), item('2027-04-01', -200), item('2027-05-01', 300)];
    const at = (today: string) => incomeGoalProgress(items, { 2027: usd(500) }, 2027, fx, today).metOn;
    expect([at('2027-02-01'), at('2027-03-01'), at('2027-04-01'), at('2027-05-01')]).toEqual([null, '2027-03-01', null, '2027-05-01']);
  });
});
