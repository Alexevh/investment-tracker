import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from './db';
import { deleteTrade, loadLedger, mergeSettings, saveAccount, saveBroker, saveCashMovement, saveDividend, saveOption, saveTrade, saveFundamentalOverrides, withholdingFromPct, setCashBalance, swapAccountOrder, ValidationError, type OptionInput } from './repositories';
import { cashBalances, computePositions } from '../domain/ledger';
import { compareAccounts } from '../domain/valuation';
import { exportBackup, parseBackup, restoreBackup } from '../services/backup/backupService';
import { maintainSnapshots, correctSnapshot } from '../services/snapshotService';

async function setup() {
  const b = await saveBroker({ name: 'IBKR' });
  const a = await saveAccount({ name: 'Cuenta 1', brokerId: b.id, baseCurrency: 'USD' });
  await saveCashMovement({ accountId: a.id, type: 'DEPOSIT', amount: 50000, currency: 'USD', date: '2026-01-01' });
  return { b, a };
}
const trade = (accountId: string, p: Partial<Parameters<typeof saveTrade>[0]> = {}) =>
  saveTrade({ accountId, ticker: 'ko', side: 'BUY', date: '2026-01-10', quantity: 100, price: 60, fees: 0, currency: 'USD', affectsCash: true, ...p });

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('reglas del ledger', () => {
  it('rechaza ventas que dejan la posición en negativo (también retroactivamente)', async () => {
    const { a } = await setup();
    const buy = await trade(a.id);
    await expect(trade(a.id, { side: 'SELL', quantity: 150, date: '2026-02-01' })).rejects.toBeInstanceOf(ValidationError);
    await trade(a.id, { side: 'SELL', quantity: 100, date: '2026-02-01' });
    // borrar la compra dejaría la venta sin respaldo
    await expect(deleteTrade(buy.id)).rejects.toBeInstanceOf(ValidationError);
  });

  it('impide mezclar monedas en una misma posición', async () => {
    const { a } = await setup();
    await trade(a.id);
    await expect(trade(a.id, { currency: 'EUR' })).rejects.toThrow(/moneda/);
  });

  it('fija el saldo con un ajuste trazable', async () => {
    const { a } = await setup();
    const diff = await setCashBalance(a.id, 'USD', 1000, '2026-01-02');
    expect(diff).toBe(-49000);
    expect(cashBalances(await loadLedger()).get(a.id)!.get('USD')).toBe(1000);
  });
});

describe('opciones con asignación', () => {
  it('CSP asignada genera la compra al strike y desasignar la elimina', async () => {
    const { a } = await setup();
    const base: OptionInput = {
      accountId: a.id, underlying: 'KO', strategy: 'CASH_SECURED_PUT', strike: 55, openDate: '2026-03-01', expirationDate: '2026-03-20',
      contracts: 1, multiplier: 100, premiumPerShare: 1, openFees: 0, currency: 'USD', status: 'OPEN',
    };
    const o = await saveOption(base);
    expect((await db.trades.toArray()).length).toBe(0);
    const assigned = await saveOption({ ...base, id: o.id, status: 'ASSIGNED', closeDate: '2026-03-20' });
    const trades = await db.trades.toArray();
    expect(trades).toHaveLength(1);
    expect(trades[0]).toMatchObject({ side: 'BUY', quantity: 100, price: 55, origin: { optionId: o.id } });
    expect(assigned.assignmentTradeId).toBe(trades[0].id);
    const l = await loadLedger();
    expect(computePositions(l.trades)[0].quantity).toBe(100);
    // 50000 + 100 prima − 5500 compra
    expect(cashBalances(l).get(a.id)!.get('USD')).toBe(44600);
    // el trade vinculado no se puede borrar directamente
    await expect(deleteTrade(trades[0].id)).rejects.toBeInstanceOf(ValidationError);
    await saveOption({ ...base, id: o.id, status: 'EXPIRED', closeDate: '2026-03-20' });
    expect(await db.trades.count()).toBe(0);
  });

  it('CC asignada sin acciones suficientes se rechaza', async () => {
    const { a } = await setup();
    await expect(
      saveOption({
        accountId: a.id, underlying: 'KO', strategy: 'COVERED_CALL', strike: 70, openDate: '2026-03-01', expirationDate: '2026-03-20', contracts: 1, multiplier: 100,
        premiumPerShare: 1, openFees: 0, currency: 'USD', referenceBasis: 'STRIKE', status: 'ASSIGNED', closeDate: '2026-03-20',
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(await db.options.count()).toBe(0); // transacción revertida
  });
});

describe('snapshots mensuales', () => {
  it('cierra el mes anterior con la composición al cierre y no lo vuelve a tocar', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-15T12:00:00'));
    const { a } = await setup();
    await trade(a.id, { date: '2026-11-10' });
    await db.quotes.put({ ticker: 'KO', price: 70, fetchedAt: new Date().toISOString(), provider: 'test' });
    await maintainSnapshots();
    expect((await db.snapshots.get('2026-11'))!.status).toBe('OPEN');

    // nuevo mes: una compra en diciembre no debe afectar noviembre
    vi.setSystemTime(new Date('2026-12-02T12:00:00'));
    await trade(a.id, { date: '2026-12-01', quantity: 50 });
    await db.quotes.put({ ticker: 'KO', price: 80, fetchedAt: new Date().toISOString(), provider: 'test' });
    await maintainSnapshots();
    const nov = (await db.snapshots.get('2026-11'))!;
    expect(nov.status).toBe('CLOSED');
    expect(nov.positions[0].quantity).toBe(100);
    expect(nov.positions[0].price).toBe(70); // precio congelado del mes
    expect(nov.totals.totalValue).toBe(50000 - 6000 + 7000);
    const dec = (await db.snapshots.get('2026-12'))!;
    expect(dec.status).toBe('OPEN');
    expect(dec.positions[0].quantity).toBe(150);

    // otra pasada no modifica el cerrado
    await maintainSnapshots();
    expect(await db.snapshots.get('2026-11')).toEqual(nov);

    // corrección explícita: queda registrada
    const fixed = await correctSnapshot('2026-11', 'Precio de cierre real', { KO: 71 });
    expect(fixed.positions[0].price).toBe(71);
    expect(fixed.corrections).toHaveLength(1);
    vi.useRealTimers();
  });
});

describe('backup JSON', () => {
  it('exporta e importa recuperando el estado íntegro', async () => {
    const { a } = await setup();
    await trade(a.id);
    await saveFundamentalOverrides('KO', { eps: 2.5, growthPct: 6 });
    await saveDividend({ accountId: a.id, ticker: 'KO', payDate: '2026-04-01', shares: 100, amountPerShare: 0.5, withholdingTax: 7.5, currency: 'USD' });
    await db.settings.put({ key: 'app', value: { reportingCurrency: 'EUR', providers: [{ id: 'finnhub', enabled: true, apiKey: 'SECRET' }], autoRefreshMinutes: 5, cacheTtlMinutes: 5, staleAfterMinutes: 30 } });
    await maintainSnapshots();
    const before = await exportBackup({ includeApiKeys: false });
    expect(JSON.stringify(before)).not.toContain('SECRET');

    const text = JSON.stringify(before);
    await Promise.all(db.tables.map((t) => t.clear()));
    const parsed = parseBackup(text);
    expect(parsed.ok).toBe(true);
    await restoreBackup(parsed.backup!, { keepCurrentApiKeys: false });
    const after = await exportBackup({ includeApiKeys: false });
    expect({ ...after, exportedAt: '' }).toEqual({ ...before, exportedAt: '' });
  });

  it('rechaza archivos inválidos o inconsistentes sin escribir nada', async () => {
    expect(parseBackup('no json').ok).toBe(false);
    expect(parseBackup(JSON.stringify({ app: 'otra' })).errors[0]).toMatch(/no es un backup/);
    expect(parseBackup(JSON.stringify({ app: 'investment-portfolio-tracker', schemaVersion: 99 })).errors[0]).toMatch(/más nueva/);
    const { a } = await setup();
    await trade(a.id);
    const b = await exportBackup({ includeApiKeys: false });
    const broken = structuredClone(b);
    broken.data.trades[0].accountId = 'inexistente';
    const r = parseBackup(JSON.stringify(broken));
    expect(r.ok).toBe(false);
    expect(r.errors.join()).toMatch(/cuenta inexistente/);
    const oversell = structuredClone(b);
    oversell.data.trades.push({ ...b.data.trades[0], id: 'x', side: 'SELL', quantity: 999, date: '2026-05-01' });
    expect(parseBackup(JSON.stringify(oversell)).errors.join()).toMatch(/negativo/);
  });
});

describe('backup: metas de ingresos y fechas de resultados', () => {
  it('se conservan al exportar y restaurar', async () => {
    const incomeGoals = { '2026': { amount: 1200, currency: 'USD' }, '2027': { amount: 0, currency: 'EUR' } };
    const at = '2026-11-10T12:00:00.000Z';
    const f = { ticker: 'AAPL', fetched: {}, sources: {}, overrides: {}, updatedAt: at, statements: { data: {}, fetchedAt: at, quarter: '2026-09-30' }, earnings: { next: '2027-01-28', checkedAt: at } };
    await db.settings.put({ key: 'app', value: mergeSettings({ incomeGoals }) });
    await db.fundamentals.put(f);
    const parsed = parseBackup(JSON.stringify(await exportBackup({ includeApiKeys: false })));
    expect(parsed.errors).toEqual([]);
    await Promise.all(db.tables.map((x) => x.clear()));
    await restoreBackup(parsed.backup!, { keepCurrentApiKeys: false });
    expect((await db.settings.get('app'))?.value.incomeGoals).toEqual(incomeGoals);
    expect(await db.fundamentals.get('AAPL')).toMatchObject({ statements: f.statements, earnings: f.earnings });
  });
});

describe('orden de cuentas', () => {
  it('intercambia cuentas, conserva el orden al editar y lo incluye en el backup', async () => {
    const b = await saveBroker({ name: 'Zeta' });
    const b2 = await saveBroker({ name: 'Alfa' });
    const z = await saveAccount({ name: 'Usada', brokerId: b.id, baseCurrency: 'USD' });
    const x = await saveAccount({ name: 'Vieja', brokerId: b2.id, baseCurrency: 'USD' });
    const names = async () => {
      const brokers = new Map((await db.brokers.toArray()).map((r) => [r.id, r.name]));
      return (await db.accounts.toArray())
        .map((a) => ({ sortOrder: a.sortOrder, brokerName: brokers.get(a.brokerId)!, accountName: a.name }))
        .sort(compareAccounts)
        .map((a) => a.accountName);
    };
    expect(await names()).toEqual(['Vieja', 'Usada']); // sin orden: por broker
    await swapAccountOrder(z.id, x.id);
    expect(await names()).toEqual(['Usada', 'Vieja']);
    await saveAccount({ id: z.id, name: 'Usada 2', brokerId: b.id, baseCurrency: 'USD', createdAt: z.createdAt });
    expect(await names()).toEqual(['Usada 2', 'Vieja']);
    const parsed = parseBackup(JSON.stringify(await exportBackup({ includeApiKeys: false })));
    expect(parsed.ok).toBe(true);
    expect(parsed.backup!.data.accounts.find((a) => a.id === z.id)?.sortOrder).toBe(0);
  });
});

describe('retención de dividendos', () => {
  it('calcula el importe a partir de un % del bruto, redondeado a centavos', async () => {
    expect(withholdingFromPct(100, 0.5, 30)).toBe(15);
    expect(withholdingFromPct(37, 0.515, 15)).toBe(2.86); // 19,055 × 15 % = 2,85825
    expect(withholdingFromPct(1, 0.25, 50)).toBe(0.13); // 0,125 → hacia arriba
    const { a } = await setup();
    await trade(a.id);
    const d = await saveDividend({ accountId: a.id, ticker: 'KO', payDate: '2026-04-01', shares: 100, amountPerShare: 0.51, withholdingTax: withholdingFromPct(100, 0.51, 30), currency: 'USD' });
    expect(d.withholdingTax).toBe(15.3);
    expect(d.netAmount).toBe(35.7);
  });
});
