import { describe, expect, it } from 'vitest';
import { formatCountdown, marketEarlyCloses, marketHolidays, marketStatus } from './marketHours';

const at = (s: string) => {
  const { next, ...r } = marketStatus(new Date(s));
  return { ...r, next: next.toISOString() };
};

describe('horario de Wall Street', () => {
  // Calendario publicado en nyse.com/markets/hours-calendars
  it('coincide con el calendario oficial 2027-2029', () => {
    const days = (y: number) => Object.keys(marketHolidays(y)).map((d) => d.slice(5));
    expect(days(2027)).toEqual(['01-01', '01-18', '02-15', '03-26', '05-31', '06-18', '07-05', '09-06', '11-25', '12-24']);
    expect(days(2028)).toEqual(['01-17', '02-21', '04-14', '05-29', '06-19', '07-04', '09-04', '11-23', '12-25']);
    expect(days(2029)).toEqual(['01-01', '01-15', '02-19', '03-30', '05-28', '06-19', '07-04', '09-03', '11-22', '12-25']);
    expect(marketEarlyCloses(2027)).toEqual(['2027-11-26']);
    expect(marketEarlyCloses(2028)).toEqual(['2028-07-03', '2028-11-24']);
    expect(marketEarlyCloses(2029)).toEqual(['2029-07-03', '2029-11-23', '2029-12-24']);
  });
  it('abre a las 9:30 y cierra a las 16:00 en punto', () => {
    expect(at('2027-01-05T14:29:59Z')).toMatchObject({ open: false, next: '2027-01-05T14:30:00.000Z' });
    expect(at('2027-01-05T14:30:00Z')).toMatchObject({ open: true, next: '2027-01-05T21:00:00.000Z' });
    expect(at('2027-01-05T21:00:00Z')).toMatchObject({ open: false, next: '2027-01-06T14:30:00.000Z' });
  });
  it('saltea feriado y fin de semana', () => {
    expect(at('2026-12-31T21:30:00Z')).toMatchObject({ open: false, holiday: undefined, next: '2027-01-04T14:30:00.000Z' });
    expect(at('2027-01-01T15:00:00Z')).toMatchObject({ open: false, holiday: 'Año Nuevo', next: '2027-01-04T14:30:00.000Z' });
  });
  it('respeta el cambio de hora de Nueva York', () => {
    // El 14/3/2027 empieza el horario de verano.
    expect(at('2027-03-12T22:00:00Z').next).toBe('2027-03-15T13:30:00.000Z');
    expect(at('2027-11-05T21:00:00Z').next).toBe('2027-11-08T14:30:00.000Z');
  });
  it('cierre anticipado a las 13:00', () => {
    expect(at('2027-11-26T15:00:00Z')).toMatchObject({ open: true, earlyClose: true, next: '2027-11-26T18:00:00.000Z' });
    expect(at('2027-11-26T18:00:00Z').next).toBe('2027-11-29T14:30:00.000Z');
  });
  it('formatea la cuenta regresiva', () => {
    expect(formatCountdown(((2 * 24 + 15) * 60 + 4) * 60_000)).toBe('2 d 15 h 04 min');
    expect(formatCountdown((3 * 3600 + 5 * 60 + 9) * 1000)).toBe('3 h 05 min 09 s');
    expect(formatCountdown(59_000)).toBe('00 min 59 s');
  });
});
