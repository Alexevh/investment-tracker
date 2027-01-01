import { describe, expect, it } from 'vitest';
import { cashBalances, computePositions, type Ledger } from './ledger';
import { optionMetrics, strikeDistance } from './options';
import { incomeItems, totalsByCurrency, totalsInReporting } from './income';
import { valuePortfolio } from './valuation';
import { buildSnapshot } from './snapshots';
import { evaluateWatch, targetDiffPct, watchZone } from './watchlist';
import { add, mul } from './money';
import type { Account, Broker, Dividend, OptionTrade, Quote, Trade } from './types';

const ts = '2026-01-01T00:00:00.000Z';
const trade = (p: Partial<Trade>): Trade => ({
  id: Math.random().toString(36),
  accountId: 'A1',
  ticker: 'KO',
  side: 'BUY',
  date: '2026-01-10',
  quantity: 10,
  price: 60,
  fees: 0,
  currency: 'USD',
  affectsCash: true,
  createdAt: ts,
  updatedAt: ts,
  ...p,
});
const option = (p: Partial<OptionTrade>): OptionTrade => ({
  id: 'O1',
  accountId: 'A1',
  underlying: 'KO',
  strategy: 'CASH_SECURED_PUT',
  optionType: 'PUT',
  strike: 50,
  openDate: '2026-02-01',
  expirationDate: '2026-03-03',
  contracts: 2,
  multiplier: 100,
  premiumPerShare: 1.25,
  openFees: 1.3,
  currency: 'USD',
  status: 'OPEN',
  createdAt: ts,
  updatedAt: ts,
  ...p,
});
const dividend = (p: Partial<Dividend>): Dividend => ({
  id: Math.random().toString(36),
  accountId: 'A1',
  ticker: 'KO',
  payDate: '2026-02-15',
  shares: 10,
  amountPerShare: 0.51,
  grossAmount: 5.1,
  withholdingTax: 1.53,
  netAmount: 3.57,
  currency: 'USD',
  createdAt: ts,
  ...p,
});
const empty: Ledger = { trades: [], cashMovements: [], dividends: [], options: [] };

describe('money', () => {
  it('evita errores de coma flotante', () => {
    expect(add(0.1, 0.2)).toBe(0.3);
    expect(mul(1.1, 3)).toBe(3.3);
  });
});

describe('posiciones (costo promedio ponderado)', () => {
  it('calcula precio medio con comisiones y realizado en ventas', () => {
    const [p] = computePositions([
      trade({ quantity: 10, price: 50, fees: 1, createdAt: '1' }),
      trade({ quantity: 10, price: 60, fees: 1, date: '2026-01-11', createdAt: '2' }),
      trade({ side: 'SELL', quantity: 5, price: 70, fees: 1, date: '2026-01-12', createdAt: '3' }),
    ]);
    // costo 1102 / 20 = 55.1 ; vende 5 → realizado 350 − 1 − 275.5 = 73.5
    expect(p.quantity).toBe(15);
    expect(p.avgCost).toBe(55.1);
    expect(p.costBasis).toBe(826.5);
    expect(p.realizedPnl).toBe(73.5);
  });

  it('separa la misma empresa en cuentas distintas', () => {
    const ps = computePositions([trade({ accountId: 'A1', price: 50 }), trade({ accountId: 'A2', price: 70 })]);
    expect(ps).toHaveLength(2);
    expect(ps.map((p) => p.avgCost).sort()).toEqual([50, 70]);
  });

  it('respeta la fecha de corte asOf', () => {
    const ps = computePositions([trade({ date: '2026-01-10' }), trade({ date: '2026-02-10', createdAt: 'z' })], '2026-01-31');
    expect(ps[0].quantity).toBe(10);
  });
});

describe('efectivo derivado del ledger', () => {
  it('suma depósitos, compras y primas sin doble conteo; los dividendos no mueven el efectivo', () => {
    const l: Ledger = {
      trades: [trade({ quantity: 10, price: 60, fees: 1 }), trade({ ticker: 'O', affectsCash: false })],
      cashMovements: [{ id: 'c', accountId: 'A1', date: '2026-01-01', type: 'DEPOSIT', amount: 10000, currency: 'USD', createdAt: ts }],
      dividends: [dividend({})],
      options: [option({})],
    };
    // 10000 − 601 + 250 − 1.3 (el dividendo de 3,57 no está marcado para sumar al efectivo)
    expect(cashBalances(l).get('A1')!.get('USD')).toBe(9647.7);
    // marcado para sumar al efectivo
    expect(cashBalances({ ...l, dividends: [dividend({ affectsCash: true })] }).get('A1')!.get('USD')).toBe(9651.27);
    expect(cashBalances(l, '2026-01-31').get('A1')!.get('USD')).toBe(9399);
  });

  it('descuenta la recompra de una opción cerrada', () => {
    const l = { ...empty, options: [option({ status: 'CLOSED', closeDate: '2026-02-20', closePricePerShare: 0.2, closeFees: 1.3 })] };
    // 250 − 1.3 − 40 − 1.3
    expect(cashBalances(l).get('A1')!.get('USD')).toBe(207.4);
  });
});

describe('métricas de opciones', () => {
  it('Cash Secured Put', () => {
    const m = optionMetrics(option({}), '2026-02-10');
    expect(m.premiumTotal).toBe(250);
    expect(m.capital).toBe(10000);
    expect(m.returnPct).toBe(2.5);
    expect(m.totalDays).toBe(30);
    expect(m.annualizedPct).toBeCloseTo(30.416667, 5);
    expect(m.dailyPct).toBeCloseTo(0.083333, 5);
    expect(m.daysRemaining).toBe(21);
    expect(m.realizedPnl).toBeNull(); // abierta: la prima no es beneficio definitivo
    expect(m.breakeven).toBe(48.75);
  });

  it('Covered Call con precio de referencia', () => {
    const m = optionMetrics(option({ strategy: 'COVERED_CALL', optionType: 'CALL', strike: 65, referenceBasis: 'UNDERLYING_AT_OPEN', referencePrice: 60, contracts: 1, premiumPerShare: 0.9, status: 'EXPIRED', closeDate: '2026-03-03' }));
    expect(m.capital).toBe(6000);
    expect(m.returnPct).toBe(1.5);
    expect(m.realizedPnl).toBe(88.7);
  });
});

describe('ingresos', () => {
  it('agrupa por moneda y no mezcla monedas sin tipo de cambio', () => {
    const items = incomeItems({ dividends: [dividend({}), dividend({ currency: 'EUR', netAmount: 10 })], options: [option({})] });
    const byCur = totalsByCurrency(items);
    expect(byCur.USD).toEqual({ dividends: 3.57, premiums: 250, buybacks: 1.3, net: 252.27 });
    expect(byCur.EUR.dividends).toBe(10);
    const r = totalsInReporting(items, { reporting: 'USD', rates: {} });
    expect(r.missingFx).toEqual(['EUR']);
    expect(r.totals.dividends).toBe(3.57);
    const r2 = totalsInReporting(items, { reporting: 'USD', rates: { EUR: { rate: 0.8, date: 'x', source: 't' } } });
    expect(r2.totals.dividends).toBe(16.07);
  });
});

const accounts: Account[] = [{ id: 'A1', brokerId: 'B1', name: 'Principal', baseCurrency: 'USD', createdAt: ts }];
const brokers: Broker[] = [{ id: 'B1', name: 'IBKR', createdAt: ts }];
const q = (ticker: string, price: number): Quote => ({ ticker, price, fetchedAt: ts, provider: 'test' });

describe('valuación y snapshot', () => {
  const ledger: Ledger = {
    ...empty,
    trades: [trade({ quantity: 10, price: 60 }), trade({ ticker: 'SAN', currency: 'EUR', quantity: 100, price: 4, affectsCash: false })],
    cashMovements: [{ id: 'c', accountId: 'A1', date: '2026-01-01', type: 'DEPOSIT', amount: 1000, currency: 'USD', createdAt: ts }],
  };
  it('consolida en moneda de reporte con FX y señala faltantes', () => {
    const v = valuePortfolio({ ledger, accounts, brokers, instruments: [], quotes: new Map([['KO', q('KO', 70)], ['SAN', q('SAN', 5)]]), fx: { reporting: 'USD', rates: { EUR: { rate: 0.8, date: 'x', source: 't' } } } });
    expect(v.totals.positionsValue).toBe(1325); // 700 + 500/0.8
    expect(v.totals.cash).toBe(400);
    expect(v.totals.invested).toBe(1100); // 600 + 400/0.8
    expect(v.totals.unrealizedPnl).toBe(225);
    const v2 = valuePortfolio({ ledger, accounts, brokers, instruments: [], quotes: new Map(), fx: { reporting: 'USD', rates: {} } });
    expect(v2.missingFx).toEqual(['EUR']);
    expect(v2.missingQuotes).toEqual(['KO', 'SAN']);
    expect(v2.totals.positionsValue).toBe(600); // KO al costo, SAN excluido por falta de FX
  });

  it('el snapshot congela la composición al cierre del mes', () => {
    const l2 = { ...ledger, trades: [...ledger.trades, trade({ date: '2026-02-05', quantity: 5, createdAt: 'z' })] };
    const s = buildSnapshot({ period: '2026-01', status: 'CLOSED', source: 'AUTO', ledger: l2, accounts, brokers, instruments: [], quotes: new Map([['KO', q('KO', 70)]]), fx: { reporting: 'USD', rates: {} }, generatedAt: ts });
    expect(s.periodEnd).toBe('2026-01-31');
    expect(s.positions.find((p) => p.ticker === 'KO')!.quantity).toBe(10);
    expect(s.accounts[0].cash).toEqual({ USD: 400 });
  });
});

describe('watchlist', () => {
  it('evalúa alertas', () => {
    expect(evaluateWatch({ targetPrice: 100, alertType: 'BELOW', tolerancePct: 0 }, 95).state).toBe('TRIGGERED');
    expect(evaluateWatch({ targetPrice: 100, alertType: 'BELOW', tolerancePct: 0 }, 105).state).toBe('WAITING');
    expect(evaluateWatch({ targetPrice: 100, alertType: 'ABOVE', tolerancePct: 0 }, 105).position).toBe('ABOVE');
    expect(evaluateWatch({ targetPrice: 100, alertType: 'REACH', tolerancePct: 1 }, 100.5).state).toBe('TRIGGERED');
    expect(evaluateWatch({ targetPrice: 100, alertType: 'REACH', tolerancePct: 1 }, null).state).toBe('NO_PRICE');
  });
  it('agrupa por distancia al objetivo', () => {
    const zone = (price: number | null, alertType: 'BELOW' | 'ABOVE' = 'BELOW', targetPrice = 100) =>
      watchZone(alertType, evaluateWatch({ targetPrice, alertType, tolerancePct: 1 }, price).diffPct, 10);
    expect([80, 100, 100.5, 110, 110.01].map((p) => zone(p))).toEqual(['HIT', 'HIT', 'NEAR', 'NEAR', 'FAR']);
    expect([120, 100, 90, 89].map((p) => zone(p, 'ABOVE'))).toEqual(['HIT', 'HIT', 'NEAR', 'FAR']);
    // Agrupado por el objetivo del análisis: sin análisis o sin cotización no hay distancia.
    expect([targetDiffPct(90, 120), targetDiffPct(90, null), targetDiffPct(undefined, 120)]).toEqual([-25, null, null]);
    expect([zone(null), zone(50, 'BELOW', 0)]).toEqual(['NONE', 'NONE']);
  });
});

describe('agrupación por cuenta', () => {
  it('separa posiciones por cuenta con subtotales y peso dentro de la cuenta', async () => {
    const { groupByAccount } = await import('./valuation');
    const accs: Account[] = [...accounts, { id: 'A2', brokerId: 'B1', name: 'Secundaria', baseCurrency: 'USD', createdAt: ts }];
    const v = valuePortfolio({
      ledger: { ...empty, trades: [trade({ quantity: 10, price: 60 }), trade({ accountId: 'A2', quantity: 10, price: 50 }), trade({ accountId: 'A2', ticker: 'O', quantity: 10, price: 50, createdAt: 'z' })] },
      accounts: accs,
      brokers,
      instruments: [],
      quotes: new Map([['KO', q('KO', 70)], ['O', q('O', 30)]]),
      fx: { reporting: 'USD', rates: {} },
    });
    const g = groupByAccount(v);
    expect(g.map((x) => x.accountName)).toEqual(['Principal', 'Secundaria']);
    expect(g[0].positions).toHaveLength(1);
    expect(g[0].positions[0].weightPct).toBe(100);
    expect(g[1].positionsValue).toBe(1000);
    expect(g[1].unrealizedPnl).toBe(0); // +200 KO, −200 O
    expect(g[1].positions.find((p) => p.ticker === 'KO')!.weightPct).toBe(70);
  });
});

describe('distancia al strike', () => {
  it('covered call: OTM si el precio está bajo el strike, ITM si lo supera', () => {
    expect(strikeDistance({ strategy: 'COVERED_CALL', strike: 110 }, 100)).toEqual({ cushionPct: 10, state: 'OTM' });
    expect(strikeDistance({ strategy: 'COVERED_CALL', strike: 103 }, 100)).toEqual({ cushionPct: 3, state: 'NEAR' });
    expect(strikeDistance({ strategy: 'COVERED_CALL', strike: 95 }, 100)).toEqual({ cushionPct: -5, state: 'ITM' });
  });
  it('cash secured put: OTM si el precio está sobre el strike, ITM si cae debajo', () => {
    expect(strikeDistance({ strategy: 'CASH_SECURED_PUT', strike: 90 }, 100)).toEqual({ cushionPct: 10, state: 'OTM' });
    expect(strikeDistance({ strategy: 'CASH_SECURED_PUT', strike: 105 }, 100)).toEqual({ cushionPct: -5, state: 'ITM' });
  });
  it('sin cotización devuelve null', () => {
    expect(strikeDistance({ strategy: 'CASH_SECURED_PUT', strike: 90 }, undefined)).toBeNull();
  });
});
