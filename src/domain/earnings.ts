import { daysBetween, toISODate } from './dates';
import type { EarningsDates, Fundamentals, ISODate } from './types';

/** Entre el cierre de un trimestre y la presentación del siguiente pasan más días que estos. */
const NEXT_REPORT_DAYS = 100;
/** Sin fechas de presentación: antigüedad del balance a partir de la cual ya debería haber otro. */
const STALE_QUARTER_DAYS = 140;
/** Una fecha que se corre menos que esto es la misma presentación postergada, no la siguiente. */
const POSTPONED_DAYS = 45;

/** Combina las fechas que informa el proveedor con las guardadas: la próxima que ya pasó queda como última. */
export function mergeEarnings(prev: EarningsDates | undefined, dates: ISODate[], today: ISODate, checkedAt: string): EarningsDates {
  const sorted = [...dates].sort();
  const next = sorted.find((d) => d >= today);
  const passed = prev?.next && prev.next < today && !(next && daysBetween(prev.next, next) < POSTPONED_DAYS) ? prev.next : undefined;
  const last = [sorted.filter((d) => d < today).at(-1), passed, prev?.last].filter((d): d is ISODate => !!d).sort().at(-1);
  return { ...(next ? { next } : {}), ...(last ? { last } : {}), checkedAt };
}

/** Presentación posterior a los estados guardados, si la hubo: conviene actualizarlos. */
export function newReportSince(f: Pick<Fundamentals, 'statements' | 'earnings'> | undefined, today: ISODate): { available: boolean; reportedOn?: ISODate } {
  const s = f?.statements;
  if (!s) return { available: false };
  const e = f.earnings;
  const last = e?.next && e.next < today ? e.next : e?.last;
  if (last) {
    const available = s.quarter ? daysBetween(s.quarter, last) > NEXT_REPORT_DAYS : last > toISODate(s.fetchedAt);
    if (available) return { available, reportedOn: last };
  }
  return { available: !!s.quarter && !e?.next && daysBetween(s.quarter, today) > STALE_QUARTER_DAYS };
}
