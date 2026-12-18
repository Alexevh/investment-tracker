import Decimal from 'decimal.js';

/**
 * Aritmética decimal centralizada. Ningún componente debe sumar/multiplicar importes
 * con operadores nativos: usar estas funciones.
 */
Decimal.set({ precision: 34, rounding: Decimal.ROUND_HALF_EVEN });

export type Num = Decimal.Value;

export const D = (v: Num | null | undefined): Decimal => new Decimal(v ?? 0);

/** Convierte a number conservando hasta 10 decimales (suficiente para precios y cantidades fraccionarias). */
export const toNum = (d: Decimal, dp = 10): number => d.toDecimalPlaces(dp).toNumber();

export const add = (...vals: Num[]): number => toNum(vals.reduce<Decimal>((acc, v) => acc.plus(v), D(0)));
export const sub = (a: Num, b: Num): number => toNum(D(a).minus(b));
export const mul = (...vals: Num[]): number => toNum(vals.reduce<Decimal>((acc, v) => acc.times(v), D(1)));
/** División segura: devuelve null si el divisor es 0. */
export const div = (a: Num, b: Num): number | null => (D(b).isZero() ? null : toNum(D(a).div(b)));
export const sum = (vals: Num[]): number => add(...vals);
/** Porcentaje a/b × 100, null si b = 0. */
export const pct = (a: Num, b: Num): number | null => (D(b).isZero() ? null : toNum(D(a).div(b).times(100), 6));
export const round = (v: Num, dp = 2): number => D(v).toDecimalPlaces(dp).toNumber();
export const isZero = (v: Num): boolean => D(v).isZero();

/** Acumulador mutable de importes por moneda, sin mezclar monedas. */
export class CurrencyBag {
  private map = new Map<string, Decimal>();

  add(currency: string, amount: Num): this {
    const prev = this.map.get(currency) ?? D(0);
    this.map.set(currency, prev.plus(amount));
    return this;
  }

  get(currency: string): number {
    return toNum(this.map.get(currency) ?? D(0));
  }

  currencies(): string[] {
    return [...this.map.keys()].sort();
  }

  toRecord(dropZero = false): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [c, v] of [...this.map.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      if (dropZero && v.isZero()) continue;
      out[c] = toNum(v);
    }
    return out;
  }
}
