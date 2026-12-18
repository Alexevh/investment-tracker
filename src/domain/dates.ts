import dayjs from 'dayjs';
import type { ISODate, PeriodKey } from './types';

export const todayISO = (): ISODate => dayjs().format('YYYY-MM-DD');
export const nowISO = (): string => new Date().toISOString();
export const toISODate = (d: Date | string | dayjs.Dayjs): ISODate => dayjs(d).format('YYYY-MM-DD');

export const periodOf = (date: ISODate | Date): PeriodKey => dayjs(date).format('YYYY-MM');
export const currentPeriod = (): PeriodKey => periodOf(new Date());

export const periodEnd = (period: PeriodKey): ISODate => dayjs(`${period}-01`).endOf('month').format('YYYY-MM-DD');
export const periodStart = (period: PeriodKey): ISODate => `${period}-01`;
export const parsePeriod = (period: PeriodKey): { year: number; month: number } => {
  const [y, m] = period.split('-').map(Number);
  return { year: y, month: m };
};
export const prevPeriod = (period: PeriodKey): PeriodKey => dayjs(`${period}-01`).subtract(1, 'month').format('YYYY-MM');
export const nextPeriod = (period: PeriodKey): PeriodKey => dayjs(`${period}-01`).add(1, 'month').format('YYYY-MM');

/** Lista de períodos entre dos períodos inclusive. */
export const periodRange = (from: PeriodKey, to: PeriodKey): PeriodKey[] => {
  const out: PeriodKey[] = [];
  let p = from;
  while (p <= to) {
    out.push(p);
    p = nextPeriod(p);
    if (out.length > 1200) break;
  }
  return out;
};

const MONTHS_ES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const monthNameEs = (month: number): string => MONTHS_ES[month - 1] ?? String(month);
export const periodLabel = (period: PeriodKey): string => {
  const { year, month } = parsePeriod(period);
  return `${monthNameEs(month)} ${year}`;
};
export const periodShortLabel = (period: PeriodKey): string => {
  const { year, month } = parsePeriod(period);
  return `${monthNameEs(month).slice(0, 3)} ${String(year).slice(2)}`;
};

/** Días calendario entre dos fechas (b − a). */
export const daysBetween = (a: ISODate, b: ISODate): number => dayjs(b).startOf('day').diff(dayjs(a).startOf('day'), 'day');

export const yearOf = (date: ISODate): number => Number(date.slice(0, 4));
