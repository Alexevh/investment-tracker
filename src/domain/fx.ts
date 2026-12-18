import { D, toNum } from './money';
import type { Currency, FxRate } from './types';

/**
 * Tabla de tipos de cambio respecto a la moneda de reporte:
 * rates[X] = unidades de X por 1 unidad de la moneda de reporte.
 */
export interface FxTable {
  reporting: Currency;
  rates: Record<Currency, { rate: number; date: string; source: string }>;
}

export function buildFxTable(reporting: Currency, rates: FxRate[]): FxTable {
  const out: FxTable = { reporting, rates: {} };
  for (const r of rates) {
    if (r.base !== reporting || !(r.rate > 0)) continue;
    const prev = out.rates[r.quote];
    // Un tipo manual tiene prioridad; si no, el más reciente.
    if (!prev || r.manual || (prev.source !== 'manual' && r.date >= prev.date)) {
      out.rates[r.quote] = { rate: r.rate, date: r.date, source: r.manual ? 'manual' : r.source };
    }
  }
  return out;
}

/** Convierte un importe a la moneda de reporte. Devuelve null si falta el tipo de cambio: nunca se asume 1:1. */
export function toReporting(amount: number, currency: Currency, fx: FxTable): number | null {
  if (currency === fx.reporting) return amount;
  const r = fx.rates[currency];
  if (!r) return null;
  return toNum(D(amount).div(r.rate));
}

export const hasRate = (currency: Currency, fx: FxTable): boolean => currency === fx.reporting || !!fx.rates[currency];

/** Texto explicativo del tipo de cambio usado, p.ej. "1 USD = 0.9336 EUR (BCE, 2026-12-17)". */
export function describeRate(currency: Currency, fx: FxTable): string {
  if (currency === fx.reporting) return '';
  const r = fx.rates[currency];
  if (!r) return `Sin tipo de cambio ${fx.reporting}/${currency}`;
  return `1 ${fx.reporting} = ${r.rate} ${currency} (${r.source}, ${r.date})`;
}

export const COMMON_CURRENCIES: Currency[] = ['USD', 'EUR', 'GBP', 'CHF', 'CAD', 'AUD', 'JPY', 'MXN', 'BRL', 'ARS', 'UYU', 'CLP', 'COP', 'HKD', 'SEK', 'NOK', 'DKK'];
