import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import 'dayjs/locale/es';

dayjs.extend(relativeTime);
dayjs.locale('es');

const nfCache = new Map<string, Intl.NumberFormat>();
const nf = (key: string, make: () => Intl.NumberFormat) => {
  let f = nfCache.get(key);
  if (!f) nfCache.set(key, (f = make()));
  return f;
};

export function fmtMoney(v: number | null | undefined, currency: string, opts: { sign?: boolean; dp?: number } = {}): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const dp = opts.dp ?? 2;
  try {
    const f = nf(`m:${currency}:${dp}:${opts.sign}`, () =>
      new Intl.NumberFormat('es-ES', { useGrouping: 'always', style: 'currency', currency, minimumFractionDigits: dp, maximumFractionDigits: dp, signDisplay: opts.sign ? 'exceptZero' : 'auto' }),
    );
    return f.format(v);
  } catch {
    return `${fmtNum(v, dp)} ${currency}`;
  }
}

export function fmtNum(v: number | null | undefined, dp = 2, maxDp = dp): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return nf(`n:${dp}:${maxDp}`, () => new Intl.NumberFormat('es-ES', { useGrouping: 'always', minimumFractionDigits: dp, maximumFractionDigits: maxDp })).format(v);
}

/** Cantidades: hasta 6 decimales para acciones fraccionarias. */
export const fmtQty = (v: number | null | undefined) => fmtNum(v, 0, 6);
export const fmtPrice = (v: number | null | undefined, currency?: string) => (currency ? fmtMoney(v, currency, { dp: 2 }) : fmtNum(v, 2, 4));

export function fmtPct(v: number | null | undefined, opts: { sign?: boolean; dp?: number } = {}): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const dp = opts.dp ?? 2;
  return `${opts.sign && v > 0 ? '+' : ''}${fmtNum(v, dp)} %`;
}

export const fmtDate = (d: string | null | undefined) => (d ? dayjs(d).format('DD/MM/YYYY') : '—');
export const fmtDateTime = (d: string | null | undefined) => (d ? dayjs(d).format('DD/MM/YYYY HH:mm') : '—');
export const fromNow = (d: string | null | undefined) => (d ? dayjs(d).fromNow() : '—');

/** Color convencional: verde ganancia, rojo pérdida, gris neutro. */
export const pnlColor = (v: number | null | undefined): string => (v === null || v === undefined || v === 0 ? 'dimmed' : v > 0 ? 'teal.7' : 'red.7');

/** Muestra importes por moneda sin sumarlos: "1.234,00 US$ · 500,00 €". */
export function fmtMulti(rec: Record<string, number>, opts: { sign?: boolean } = {}): string {
  const entries = Object.entries(rec).filter(([, v]) => v !== 0);
  if (entries.length === 0) return '—';
  return entries.map(([c, v]) => fmtMoney(v, c, opts)).join(' · ');
}
