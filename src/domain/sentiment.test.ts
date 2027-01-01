import { describe, expect, it } from 'vitest';
import { lastClosedSession } from './marketHours';
import { percentileRank, priceSignals, sentimentIndex, sentimentLabel, volatilitySignal, type DailyClose, type SentimentSignal } from './sentiment';

const series = (n: number, f: (i: number) => number): DailyClose[] =>
  Array.from({ length: n }, (_, i) => ({ date: new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10), close: f(i) }));
const wave = (i: number) => 100 + 5 * Math.sin(i / 9);
const sig = (score: number, date = '2026-12-31'): SentimentSignal => ({ score, value: 0, date });

describe('sentimiento del mercado', () => {
  it('ubica un valor entre los del último año', () => {
    expect(percentileRank([1, 2, 3, 4], 4)).toBe(87.5);
    expect(percentileRank([5, 5], 5)).toBe(50);
  });
  it('un salto del VIX es miedo; una caída, codicia', () => {
    const vix = (last: number) => volatilitySignal(series(400, (i) => (i === 399 ? last : 16 + Math.sin(i / 9))))!;
    expect(vix(40).score).toBe(0);
    expect(vix(40).level).toBe(40);
    expect(vix(8).score).toBe(100);
  });
  it('bolsa en alza con bonos quietos es codicia; un desplome es miedo', () => {
    const run = (k: number) => {
      const risky = series(400, (i) => wave(i) * (i > 390 ? 1 + k * (i - 390) : 1));
      return priceSignals({ stocks: risky, highYield: risky, treasuries: series(400, () => 100) });
    };
    expect(Object.values(run(0.03)).map((s) => s.score)).toEqual([100, 100, 100]);
    expect(Object.values(run(-0.03)).map((s) => s.score)).toEqual([0, 0, 0]);
    expect(run(0.03).momentum!.date).toBe(series(400, wave)[399].date);
  });
  it('calcula los valores y tolera fechas que faltan en una de las series', () => {
    const stocks = series(200, (i) => (i === 199 ? 110 : 100));
    const treasuries = series(200, (i) => (i === 199 ? 102 : 100)).filter((_, i) => i !== 150);
    expect(priceSignals({ stocks, treasuries, highYield: stocks }).haven!.value).toBeCloseTo(8);
  });
  it('sin historia suficiente no inventa señales', () => {
    const s = series(140, wave);
    expect(Object.keys(priceSignals({ stocks: s, treasuries: s, highYield: [] }))).toEqual([]);
    expect(volatilitySignal([])).toBeNull();
  });
  it('promedia solo señales vigentes y exige al menos 3', () => {
    const s = { momentum: sig(80), haven: sig(60), risk: sig(40) };
    expect(sentimentIndex(s, '2026-12-31')).toBe(60);
    expect(sentimentIndex({ ...s, volatility: sig(0, '2026-12-20') }, '2026-12-31')).toBe(60);
    expect(sentimentIndex({ ...s, volatility: sig(20, '2026-12-30') }, '2026-12-31')).toBe(50);
    expect(sentimentIndex({ volatility: sig(20) }, '2026-12-31')).toBeNull();
  });
  it('etiquetas', () => {
    expect([24, 25, 45, 55, 56, 75, 76].map((n) => sentimentLabel(n).label)).toEqual(['Miedo extremo', 'Miedo', 'Neutral', 'Neutral', 'Codicia', 'Codicia', 'Codicia extrema']);
  });
  it('última rueda cerrada', () => {
    expect(lastClosedSession(new Date('2027-01-01T15:00:00Z'))).toBe('2026-12-31');
    expect(lastClosedSession(new Date('2027-01-04T20:59:00Z'))).toBe('2026-12-31');
    expect(lastClosedSession(new Date('2027-01-04T21:00:00Z'))).toBe('2027-01-04');
  });
});
