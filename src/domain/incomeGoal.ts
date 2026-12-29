import { D, toNum } from './money';
import { toReporting, type FxTable } from './fx';
import type { IncomeItem } from './income';
import type { IncomeGoal, ISODate } from './types';

export type IncomeGoals = Record<string, IncomeGoal>;

/** Meta de un año: la propia o, si no tiene, la del último año anterior que la haya definido. Importe 0 = sin meta. */
export function incomeGoalFor(goals: IncomeGoals | undefined, year: number): IncomeGoal | null {
  const from = Object.keys(goals ?? {}).map(Number).filter((y) => y <= year);
  const goal = from.length ? goals![Math.max(...from)] : undefined;
  return goal && goal.amount > 0 && goal.currency ? goal : null;
}

export interface GoalProgress {
  /** Ingresos netos del año, en la moneda de reporte. */
  net: number;
  /** Meta en la moneda de reporte; null si no hay o si falta el tipo de cambio. */
  target: number | null;
  /** Día desde el que la meta está cumplida. Una recompra posterior que baje el total la vuelve a abrir. */
  metOn: ISODate | null;
}

/** Avance del año hasta hoy, con ingresos netos de recompras y comisiones. */
export function incomeGoalProgress(items: IncomeItem[], goals: IncomeGoals | undefined, year: number, fx: FxTable, today: ISODate): GoalProgress {
  const goal = incomeGoalFor(goals, year);
  const target = goal && toReporting(goal.amount, goal.currency, fx);
  const byDay = new Map<ISODate, number>();
  for (const i of items) {
    if (i.year !== year || i.date > today) continue;
    const v = toReporting(i.amount, i.currency, fx);
    if (v !== null) byDay.set(i.date, toNum(D(byDay.get(i.date) ?? 0).plus(v)));
  }
  let net = 0;
  let metOn: ISODate | null = null;
  // Se cierra cada día completo: una venta y su comisión no se miran por separado.
  for (const [date, amount] of [...byDay].sort(([a], [b]) => a.localeCompare(b))) {
    net = toNum(D(net).plus(amount));
    if (target === null || net < target) metOn = null;
    else metOn ??= date;
  }
  return { net, target, metOn };
}
