import { describe, expect, it } from 'vitest';
import { mergeEarnings, newReportSince } from './earnings';

const at = '2026-12-30T12:00:00.000Z';
const statements = { data: {}, fetchedAt: '2026-11-10T12:00:00.000Z', quarter: '2026-09-30' };

describe('fechas de presentación de resultados', () => {
  it('separa la última de la próxima', () => {
    expect(mergeEarnings(undefined, ['2027-01-28', '2026-10-29'], '2026-12-30', at)).toEqual({ last: '2026-10-29', next: '2027-01-28', checkedAt: at });
  });
  it('la próxima que ya pasó queda como última; una postergada no', () => {
    const prev = { next: '2027-01-28', checkedAt: at };
    expect(mergeEarnings(prev, ['2027-04-28'], '2027-02-01', at)).toMatchObject({ last: '2027-01-28', next: '2027-04-28' });
    expect(mergeEarnings(prev, ['2027-02-05'], '2027-02-01', at)).toEqual({ next: '2027-02-05', checkedAt: at });
  });
  it('los estados están al día hasta la siguiente presentación', () => {
    const earnings = { last: '2026-10-29', next: '2027-01-28', checkedAt: at };
    expect(newReportSince({ statements, earnings }, '2026-12-30').available).toBe(false);
    expect(newReportSince({ statements, earnings }, '2027-01-28').available).toBe(false);
    expect(newReportSince({ statements, earnings }, '2027-01-29')).toEqual({ available: true, reportedOn: '2027-01-28' });
  });
  it('si se actualizó tras la presentación pero el proveedor aún no tenía el trimestre, sigue pendiente', () => {
    const earnings = { last: '2027-01-28', next: '2027-04-28', checkedAt: at };
    expect(newReportSince({ statements: { ...statements, fetchedAt: '2027-01-29T12:00:00.000Z' }, earnings }, '2027-01-30').available).toBe(true);
    expect(newReportSince({ statements: { ...statements, quarter: '2026-12-31' }, earnings }, '2027-02-10').available).toBe(false);
  });
  it('datos guardados sin trimestre usan la fecha de consulta; sin calendario, la antigüedad', () => {
    const old = { data: {}, fetchedAt: statements.fetchedAt };
    expect(newReportSince({ statements: old, earnings: { last: '2026-10-29', checkedAt: at } }, '2026-12-30').available).toBe(false);
    expect(newReportSince({ statements: old, earnings: { last: '2026-12-01', checkedAt: at } }, '2026-12-30').available).toBe(true);
    expect(newReportSince({ statements }, '2026-12-30').available).toBe(false);
    expect(newReportSince({ statements }, '2027-03-01').available).toBe(true);
  });
});
