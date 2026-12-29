import { yearOf } from '../domain/dates';
import type { FxTable } from '../domain/fx';
import { incomeItems } from '../domain/income';
import { incomeGoalProgress, type IncomeGoals } from '../domain/incomeGoal';
import type { Ledger } from '../domain/ledger';
import type { HubEvent, HubSummaryInput } from './hub-client';

export const HUB_APP_ID = 'investment-tracker';

const CLOSED = { CLOSED: 'Opción cerrada', EXPIRED: 'Opción vencida', ASSIGNED: 'Opción asignada' };

export interface IncomeContext {
  goals: IncomeGoals | undefined;
  fx: FxTable;
  today: string;
}

/** Años en que se cumplió la meta de ingresos: solo el año y el día. */
function goalEvents(ledger: Ledger, { goals, fx, today }: IncomeContext): HubEvent[] {
  if (!goals) return [];
  const items = incomeItems(ledger);
  return [...new Set(items.map((i) => i.year))].flatMap((year) => {
    const { metOn } = year <= yearOf(today) ? incomeGoalProgress(items, goals, year, fx, today) : { metOn: null };
    return metOn ? [{ id: `meta-ingresos-${year}`, date: metOn, description: `Meta de ingresos de ${year} cumplida`, category: 'hito' }] : [];
  });
}

/** Resumen para Personal Hub: solo qué se registró y cuándo. Nunca importes, cantidades, tickers ni brokers. */
export function hubSummary(ledger: Ledger, counts: { positions: number; watchlist: number }, income: IncomeContext): HubSummaryInput {
  const recentEvents: HubEvent[] = [
    // Las compras y ventas que genera una asignación ya están contadas en su opción.
    ...ledger.trades.filter((t) => !t.origin).map((t) => ({ id: `op-${t.id}`, date: t.date, description: t.side === 'BUY' ? 'Compra registrada' : 'Venta registrada', category: 'inversion' })),
    ...ledger.options.map((o) => ({ id: `opcion-${o.id}`, date: o.openDate, description: 'Opción vendida', category: 'inversion' })),
    ...ledger.options.flatMap((o) => (o.status !== 'OPEN' && o.closeDate ? [{ id: `opcion-cierre-${o.id}`, date: o.closeDate, description: CLOSED[o.status], category: 'inversion' }] : [])),
    ...ledger.dividends.map((d) => ({ id: `dividendo-${d.id}`, date: d.payDate, description: 'Dividendo cobrado', category: 'dividendo' })),
    ...ledger.cashMovements.map((m) => ({ id: `efectivo-${m.id}`, date: m.date, description: 'Movimiento de efectivo registrado', category: 'efectivo' })),
    ...goalEvents(ledger, income),
  ];
  return {
    appId: HUB_APP_ID,
    appName: 'Portfolio Tracker',
    appDescription: 'Acciones, opciones, dividendos y snapshots.',
    appUrl: 'https://alexevh.github.io/investment-tracker/',
    icon: 'chart-line',
    stats: {
      'Posiciones abiertas': counts.positions,
      'Opciones abiertas': ledger.options.filter((o) => o.status === 'OPEN').length,
      'En seguimiento': counts.watchlist,
    },
    recentEvents,
  };
}
