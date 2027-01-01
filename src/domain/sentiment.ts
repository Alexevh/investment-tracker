import type { ISODate } from './types';

/**
 * Sentimiento del mercado (miedo/codicia), estimación propia con señales parecidas a las del índice de CNN.
 * Cada señal se puntúa de 0 (miedo) a 100 (codicia) según qué lugar ocupa el valor de hoy entre los del
 * último año; el índice es el promedio simple de las señales disponibles.
 */
export interface DailyClose {
  date: ISODate;
  close: number;
}

export type SignalId = 'volatility' | 'momentum' | 'haven' | 'risk';

export interface SentimentSignal {
  /** 0 = miedo, 100 = codicia. */
  score: number;
  /** Valor de la señal en %: desvío contra el promedio, o diferencia de rendimiento. */
  value: number;
  /** Solo volatilidad: cierre del VIX. */
  level?: number;
  /** Fecha del último cierre usado. */
  date: ISODate;
}

export type SentimentSignals = Partial<Record<SignalId, SentimentSignal>>;

const YEAR = 252;
/** Mínimo de días para comparar (medio año). */
const MIN_HISTORY = 126;

/** Lugar de `value` dentro de `history`, de 0 a 100 (los empates cuentan la mitad). */
export function percentileRank(history: number[], value: number): number {
  const below = history.filter((x) => x < value).length;
  const equal = history.filter((x) => x === value).length;
  return ((below + equal / 2) / history.length) * 100;
}

const toSignal = (points: DailyClose[], invert = false): SentimentSignal | null => {
  const year = points.slice(-YEAR);
  if (year.length < MIN_HISTORY) return null;
  const last = year[year.length - 1];
  const rank = percentileRank(year.map((p) => p.close), last.close);
  return { score: Math.round(invert ? 100 - rank : rank), value: last.close, date: last.date };
};

/** Desvío % de cada cierre contra su promedio móvil de `n` días. */
const vsAverage = (s: DailyClose[], n: number): DailyClose[] => {
  const out: DailyClose[] = [];
  let sum = 0;
  s.forEach((p, i) => {
    sum += p.close - (i >= n ? s[i - n].close : 0);
    if (i >= n - 1) out.push({ date: p.date, close: (p.close / (sum / n) - 1) * 100 });
  });
  return out;
};

/** Rendimiento de `a` menos el de `b` en los últimos `n` días, en puntos porcentuales (solo fechas comunes). */
const returnGap = (a: DailyClose[], b: DailyClose[], n: number): DailyClose[] => {
  const byDate = new Map(b.map((p) => [p.date, p.close]));
  const both = a.filter((p) => byDate.has(p.date)).map((p) => ({ date: p.date, a: p.close, b: byDate.get(p.date)! }));
  return both.slice(n).map((p, i) => ({ date: p.date, close: (p.a / both[i].a - p.b / both[i].b) * 100 }));
};

/** VIX contra su promedio de 50 días: más volatilidad = más miedo. */
export function volatilitySignal(vix: DailyClose[]): SentimentSignal | null {
  const s = toSignal(vsAverage(vix, 50), true);
  return s && { ...s, level: vix[vix.length - 1].close };
}

/** Señales de precios. Todas las series van de la fecha más vieja a la más nueva. */
export function priceSignals({ stocks, treasuries, highYield }: { stocks: DailyClose[]; treasuries: DailyClose[]; highYield: DailyClose[] }): SentimentSignals {
  const out: SentimentSignals = {};
  const momentum = toSignal(vsAverage(stocks, 125));
  const haven = toSignal(returnGap(stocks, treasuries, 20));
  const risk = toSignal(returnGap(highYield, treasuries, 20));
  if (momentum) out.momentum = momentum;
  if (haven) out.haven = haven;
  if (risk) out.risk = risk;
  return out;
}

/** Una señal con más de una semana de atraso respecto de la última rueda no representa el momento actual. */
export const isSignalStale = (s: SentimentSignal, lastSession: ISODate): boolean => Date.parse(lastSession) - Date.parse(s.date) > 7 * 86_400_000;

/** Promedio de las señales vigentes; null si hay menos de 3 (no alcanza para hablar de un índice). */
export function sentimentIndex(signals: SentimentSignals, lastSession: ISODate): number | null {
  const ok = Object.values(signals).filter((s) => !isSignalStale(s, lastSession));
  return ok.length < 3 ? null : Math.round(ok.reduce((a, s) => a + s.score, 0) / ok.length);
}

export function sentimentLabel(score: number): { label: string; color: string } {
  if (score < 25) return { label: 'Miedo extremo', color: 'red' };
  if (score < 45) return { label: 'Miedo', color: 'orange' };
  if (score <= 55) return { label: 'Neutral', color: 'yellow' };
  if (score <= 75) return { label: 'Codicia', color: 'lime' };
  return { label: 'Codicia extrema', color: 'green' };
}
