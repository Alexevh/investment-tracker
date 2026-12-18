import type { Fundamentals, FundamentalsData, ValuationAssumptions } from './types';

/**
 * Modelos de valor intrínseco por acción. Son estimaciones que dependen de supuestos
 * (crecimiento, tasas): sirven para comparar contra el precio, no son una recomendación.
 * Se usan números de punto flotante porque son proyecciones, no importes contables.
 */

export type ModelId = 'graham' | 'lynch' | 'dcf' | 'pabrai' | 'pffo' | 'ddm';

export interface ModelResult {
  id: ModelId;
  name: string;
  /** Valor intrínseco por acción; null si el modelo no aplica con los datos disponibles. */
  value: number | null;
  /** Por qué no aplica (cuando value es null). */
  reason?: string;
  /** (valor / precio − 1) × 100. */
  upsidePct: number | null;
  /** Fórmula con los números usados. */
  detail: string;
  /** Datos complementarios del modelo. */
  extra?: { label: string; value: string }[];
}

export type Verdict = 'ATTRACTIVE' | 'UNDERVALUED' | 'FAIR' | 'EXPENSIVE' | 'NO_DATA';

export const VERDICT_LABEL: Record<Verdict, string> = {
  ATTRACTIVE: 'Atractivo (con margen de seguridad)',
  UNDERVALUED: 'Por debajo del valor estimado',
  FAIR: 'Cerca del valor justo',
  EXPENSIVE: 'Caro',
  NO_DATA: 'Sin datos suficientes',
};
export const VERDICT_COLOR: Record<Verdict, string> = { ATTRACTIVE: 'teal', UNDERVALUED: 'green', FAIR: 'yellow', EXPENSIVE: 'red', NO_DATA: 'gray' };

export interface IntrinsicAnalysis {
  price: number | null;
  /** Se valuó como REIT (FFO/AFFO y dividendos en lugar de BPA y FCF). */
  reit: boolean;
  /** REITs: flujo usado (AFFO si está, si no FFO) y su nombre. */
  reitCash: { label: 'AFFO' | 'FFO'; value: number } | null;
  inputs: FundamentalsData;
  /** Crecimiento efectivamente usado (con tope). */
  growthUsedPct: number | null;
  dividendYieldPct: number | null;
  models: ModelResult[];
  /** Precio objetivo: mediana de los modelos que aplican. */
  target: number | null;
  /** Precio de compra: objetivo × (1 − margen de seguridad). */
  buyBelow: number | null;
  upsidePct: number | null;
  verdict: Verdict;
  /** Cuántos modelos valúan la acción por encima del precio actual. */
  modelsAbovePrice: number;
  validModels: number;
}

const GRAHAM_BASE_YIELD = 4.4;
/** Precio por encima del objetivo que todavía se considera "precio justo". */
const FAIR_BAND = 0.1;

const valid = (n: number | undefined | null): n is number => typeof n === 'number' && Number.isFinite(n);
const r2 = (n: number) => Math.round(n * 100) / 100;
const f2 = (n: number) => n.toLocaleString('es-ES', { maximumFractionDigits: 2, useGrouping: 'always' } as Intl.NumberFormatOptions);
const upside = (value: number | null, price: number | null) => (value !== null && price && price > 0 ? r2((value / price - 1) * 100) : null);

/** Datos efectivos: las correcciones del usuario reemplazan a lo obtenido del proveedor. */
export function effectiveFundamentals(f: Pick<Fundamentals, 'fetched' | 'overrides'> | undefined): FundamentalsData {
  if (!f) return {};
  const out: FundamentalsData = { ...f.fetched };
  for (const [k, v] of Object.entries(f.overrides ?? {})) if (valid(v)) out[k as keyof FundamentalsData] = v;
  return out;
}

const DEFAULT_REIT = { reitFairPffo: 15, reitRequiredReturnPct: 9 };

/** ¿Se valúa como REIT? La elección del usuario tiene prioridad sobre la detección del proveedor. */
export function isReit(f: Pick<Fundamentals, 'isReit' | 'isReitOverride'> | undefined): boolean {
  return f?.isReitOverride ?? f?.isReit ?? false;
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Graham revisado (1974): V = BPA × (8,5 + 2g) × 4,4 / Y. */
export function grahamValue(eps: number | undefined, g: number | null, aaaYieldPct: number, bvps?: number): ModelResult {
  const base = { id: 'graham' as const, name: 'Graham', upsidePct: null };
  const extra: ModelResult['extra'] = [];
  if (valid(eps) && valid(bvps) && eps > 0 && bvps > 0) extra.push({ label: 'Número de Graham √(22,5 × BPA × VL)', value: f2(r2(Math.sqrt(22.5 * eps * bvps))) });
  if (!valid(eps) || eps <= 0) return { ...base, value: null, reason: 'Requiere beneficio por acción positivo', detail: 'V = BPA × (8,5 + 2g) × 4,4 / Y', extra };
  if (g === null) return { ...base, value: null, reason: 'Falta el crecimiento esperado', detail: 'V = BPA × (8,5 + 2g) × 4,4 / Y', extra };
  if (!(aaaYieldPct > 0)) return { ...base, value: null, reason: 'El rendimiento AAA debe ser mayor que 0', detail: '', extra };
  const gg = Math.max(0, g);
  const value = r2((eps * (8.5 + 2 * gg) * GRAHAM_BASE_YIELD) / aaaYieldPct);
  return { ...base, value, detail: `${f2(eps)} × (8,5 + 2 × ${f2(gg)}) × 4,4 / ${f2(aaaYieldPct)}`, extra };
}

/** Peter Lynch: P/E justo = crecimiento + rendimiento por dividendo (PEG = 1). */
export function lynchValue(eps: number | undefined, g: number | null, dyPct: number | null, price: number | null, earningsLabel = 'BPA'): ModelResult {
  const base = { id: 'lynch' as const, name: earningsLabel === 'BPA' ? 'Lynch' : `Lynch (con ${earningsLabel})`, upsidePct: null };
  const detail0 = `V = ${earningsLabel} × (g + rendimiento por dividendo)`;
  if (!valid(eps) || eps <= 0) return { ...base, value: null, reason: earningsLabel === 'BPA' ? 'Requiere beneficio por acción positivo' : `Requiere ${earningsLabel} positivo`, detail: detail0 };
  if (g === null) return { ...base, value: null, reason: 'Falta el crecimiento esperado', detail: detail0 };
  const dy = dyPct ?? 0;
  const fairPe = g + dy;
  if (fairPe <= 0) return { ...base, value: null, reason: 'Sin crecimiento ni dividendos: el modelo no aplica', detail: detail0 };
  const extra: ModelResult['extra'] = [];
  if (price && price > 0) {
    const pe = price / eps;
    const ratio = fairPe / pe;
    const peLabel = earningsLabel === 'BPA' ? 'P/E' : `P/${earningsLabel}`;
    extra.push({ label: `${peLabel} actual`, value: f2(r2(pe)) });
    extra.push({ label: `Ratio de Lynch (g + div.) / ${peLabel}`, value: `${f2(r2(ratio))} — ${ratio >= 2 ? 'muy atractivo' : ratio >= 1.5 ? 'atractivo' : ratio >= 1 ? 'razonable' : 'caro'}` });
  }
  return { ...base, value: r2(eps * fairPe), detail: `${f2(eps)} × (${f2(g)} + ${f2(r2(dy))})`, extra };
}

interface Dcf10 {
  fcf0: number;
  growth: (year: number) => number;
  discountPct: number;
  terminal: (fcf10: number) => number;
}
function dcf10({ fcf0, growth, discountPct, terminal }: Dcf10): { value: number; pvFlows: number; pvTerminal: number } {
  const r = discountPct / 100;
  let cf = fcf0;
  let pvFlows = 0;
  for (let t = 1; t <= 10; t++) {
    cf *= 1 + growth(t) / 100;
    pvFlows += cf / (1 + r) ** t;
  }
  const pvTerminal = terminal(cf) / (1 + r) ** 10;
  return { value: pvFlows + pvTerminal, pvFlows, pvTerminal };
}

/**
 * DCF clásico en dos etapas sobre el FCF por acción: g los años 1–5, convergencia lineal
 * hasta el crecimiento perpetuo en los años 6–10 y valor terminal de Gordon.
 */
export function dcfValue(fcf: number | undefined, g: number | null, a: ValuationAssumptions, cashLabel = 'FCF'): ModelResult {
  const base = { id: 'dcf' as const, name: cashLabel === 'FCF' ? 'DCF (flujo de caja descontado)' : `DCF sobre ${cashLabel}`, upsidePct: null };
  const detail0 = `${cashLabel} × crecimiento ${g ?? 'g'} % (años 1–5) → ${a.terminalGrowthPct} % (año 10), descuento ${a.discountRatePct} %, valor terminal de Gordon`;
  if (!valid(fcf) || fcf <= 0) return { ...base, value: null, reason: cashLabel === 'FCF' ? 'Requiere flujo de caja libre positivo' : `Requiere ${cashLabel} positivo`, detail: detail0 };
  if (g === null) return { ...base, value: null, reason: 'Falta el crecimiento esperado', detail: detail0 };
  if (a.discountRatePct <= a.terminalGrowthPct) return { ...base, value: null, reason: 'La tasa de descuento debe superar el crecimiento perpetuo', detail: detail0 };
  const tg = a.terminalGrowthPct;
  const res = dcf10({
    fcf0: fcf,
    growth: (t) => (t <= 5 ? g : g + ((tg - g) * (t - 5)) / 5),
    discountPct: a.discountRatePct,
    terminal: (cf10) => (cf10 * (1 + tg / 100)) / ((a.discountRatePct - tg) / 100),
  });
  return {
    ...base,
    value: r2(res.value),
    detail: `${cashLabel} ${f2(fcf)}; g ${f2(g)} % años 1–5 → ${f2(tg)} % al año 10; descuento ${f2(a.discountRatePct)} %`,
    extra: [
      { label: 'Valor presente de 10 años de flujos', value: f2(r2(res.pvFlows)) },
      { label: 'Valor presente del valor terminal', value: `${f2(r2(res.pvTerminal))} (${Math.round((res.pvTerminal / res.value) * 100)} % del total)` },
    ],
  };
}

/**
 * DCF de Mohnish Pabrai (The Dhandho Investor): 10 años de FCF creciendo g los años 1–5
 * y g/2 los años 6–10; venta al final a un múltiplo conservador del FCF del año 10;
 * todo descontado a una tasa exigida alta.
 */
export function pabraiValue(fcf: number | undefined, g: number | null, a: ValuationAssumptions, cashLabel = 'FCF'): ModelResult {
  const base = { id: 'pabrai' as const, name: cashLabel === 'FCF' ? 'DCF de Pabrai' : `DCF de Pabrai sobre ${cashLabel}`, upsidePct: null };
  const detail0 = `${cashLabel} × g (años 1–5), g/2 (años 6–10), salida ${a.pabraiExitMultiple}× FCF año 10, tasa ${a.pabraiDiscountRatePct} %`;
  if (!valid(fcf) || fcf <= 0) return { ...base, value: null, reason: cashLabel === 'FCF' ? 'Requiere flujo de caja libre positivo' : `Requiere ${cashLabel} positivo`, detail: detail0 };
  if (g === null) return { ...base, value: null, reason: 'Falta el crecimiento esperado', detail: detail0 };
  if (!(a.pabraiDiscountRatePct > 0)) return { ...base, value: null, reason: 'La tasa exigida debe ser mayor que 0', detail: detail0 };
  const res = dcf10({ fcf0: fcf, growth: (t) => (t <= 5 ? g : g / 2), discountPct: a.pabraiDiscountRatePct, terminal: (cf10) => cf10 * a.pabraiExitMultiple });
  return {
    ...base,
    value: r2(res.value),
    detail: `${cashLabel} ${f2(fcf)}; g ${f2(g)} % años 1–5, ${f2(g / 2)} % años 6–10; salida ${f2(a.pabraiExitMultiple)}×; tasa ${f2(a.pabraiDiscountRatePct)} %`,
    extra: [
      { label: 'Valor presente de 10 años de flujos', value: f2(r2(res.pvFlows)) },
      { label: 'Valor presente de la venta', value: f2(r2(res.pvTerminal)) },
    ],
  };
}

/** REITs: múltiplo P/FFO (o P/AFFO) justo × FFO (o AFFO) por acción. */
export function pffoValue(cash: { label: 'AFFO' | 'FFO'; value: number } | null, fairMultiple: number, price: number | null, dividend?: number): ModelResult {
  const base = { id: 'pffo' as const, name: `Múltiplo P/${cash?.label ?? 'FFO'}`, upsidePct: null };
  if (!cash || cash.value <= 0) return { ...base, value: null, reason: 'Requiere FFO o AFFO por acción positivo', detail: 'V = FFO (o AFFO) × múltiplo justo' };
  if (!(fairMultiple > 0)) return { ...base, value: null, reason: 'El múltiplo justo debe ser mayor que 0', detail: '' };
  const extra: ModelResult['extra'] = [];
  if (price && price > 0) extra.push({ label: `P/${cash.label} actual`, value: `${f2(r2(price / cash.value))}×` });
  if (valid(dividend) && dividend > 0) {
    const payout = (dividend / cash.value) * 100;
    extra.push({ label: `Payout (dividendo / ${cash.label})`, value: `${f2(r2(payout))} %${payout > 100 ? ' — el dividendo no está cubierto' : payout > 90 ? ' — cobertura justa' : ''}` });
  }
  return { ...base, value: r2(cash.value * fairMultiple), detail: `${f2(cash.value)} × ${f2(fairMultiple)}`, extra };
}

/** Modelo de dividendos descontados de Gordon: V = D × (1 + g) / (r − g). */
export function ddmValue(dividend: number | undefined, g: number | null, requiredPct: number): ModelResult {
  const base = { id: 'ddm' as const, name: 'Dividendo descontado (Gordon)', upsidePct: null };
  const detail0 = 'V = D × (1 + g) / (r − g)';
  if (!valid(dividend) || dividend <= 0) return { ...base, value: null, reason: 'Requiere dividendo por acción positivo', detail: detail0 };
  if (g === null) return { ...base, value: null, reason: 'Falta el crecimiento esperado', detail: detail0 };
  if (requiredPct <= g) return { ...base, value: null, reason: `El retorno exigido (${f2(requiredPct)} %) debe superar el crecimiento (${f2(g)} %): bajá el crecimiento del dividendo`, detail: detail0 };
  const value = r2((dividend * (1 + g / 100)) / ((requiredPct - g) / 100));
  return { ...base, value, detail: `${f2(dividend)} × (1 + ${f2(g)} %) / (${f2(requiredPct)} % − ${f2(g)} %)` };
}

export function verdictFor(price: number | null, target: number | null, buyBelow: number | null): Verdict {
  if (!price || target === null || buyBelow === null) return 'NO_DATA';
  if (price <= buyBelow) return 'ATTRACTIVE';
  if (price <= target) return 'UNDERVALUED';
  if (price <= target * (1 + FAIR_BAND)) return 'FAIR';
  return 'EXPENSIVE';
}

export function analyzeIntrinsic(price: number | null | undefined, inputs: FundamentalsData, a: ValuationAssumptions, opts: { reit?: boolean } = {}): IntrinsicAnalysis {
  const p = valid(price) && price > 0 ? price : null;
  const g = valid(inputs.growthPct) ? Math.min(inputs.growthPct, a.maxGrowthPct) : null;
  const dy = valid(inputs.dividendPerShare) && p ? r2((inputs.dividendPerShare / p) * 100) : null;
  const reit = !!opts.reit;
  // REITs: AFFO es la medida más fiel del flujo distribuible; si no está, FFO.
  const reitCash = !reit
    ? null
    : valid(inputs.affoPerShare) && inputs.affoPerShare > 0
      ? { label: 'AFFO' as const, value: inputs.affoPerShare }
      : valid(inputs.ffoPerShare)
        ? { label: 'FFO' as const, value: inputs.ffoPerShare }
        : null;
  // Lynch compara contra el P/FFO de mercado: usa FFO y, si no está, AFFO.
  const lynchCash = !reit ? null : valid(inputs.ffoPerShare) ? { label: 'FFO', value: inputs.ffoPerShare } : reitCash;
  const fairPffo = a.reitFairPffo ?? DEFAULT_REIT.reitFairPffo;
  const ddmRate = a.reitRequiredReturnPct ?? DEFAULT_REIT.reitRequiredReturnPct;
  const models = (
    reit
      ? [
          pffoValue(reitCash, fairPffo, p, inputs.dividendPerShare),
          ddmValue(inputs.dividendPerShare, g, ddmRate),
          lynchValue(lynchCash?.value, g, dy, p, lynchCash?.label ?? 'FFO'),
          dcfValue(reitCash?.value, g, a, reitCash?.label ?? 'FFO'),
          pabraiValue(reitCash?.value, g, a, reitCash?.label ?? 'FFO'),
          {
            ...grahamValue(undefined, null, a.aaaYieldPct),
            reason: 'en los REITs la depreciación de los inmuebles deprime el BPA aunque los activos no pierdan valor',
          },
        ]
      : [
          grahamValue(inputs.eps, g, a.aaaYieldPct, inputs.bookValuePerShare),
          lynchValue(inputs.eps, g, dy, p),
          dcfValue(inputs.fcfPerShare, g, a),
          pabraiValue(inputs.fcfPerShare, g, a),
        ]
  ).map((m) => ({ ...m, upsidePct: upside(m.value, p) }));
  const values = models.map((m) => m.value).filter((v): v is number => v !== null && v > 0);
  const t = median(values);
  const target = t === null ? null : r2(t);
  const buyBelow = target === null ? null : r2(target * (1 - a.marginOfSafetyPct / 100));
  return {
    price: p,
    reit,
    reitCash,
    inputs,
    growthUsedPct: g,
    dividendYieldPct: dy,
    models,
    target,
    buyBelow,
    upsidePct: upside(target, p),
    verdict: verdictFor(p, target, buyBelow),
    modelsAbovePrice: p ? values.filter((v) => v > p).length : 0,
    validModels: values.length,
  };
}

/** Tasa de crecimiento anual compuesta, en %, o null si no es calculable (valores no positivos). */
export function cagrPct(first: number, last: number, years: number): number | null {
  if (!(first > 0) || !(last > 0) || !(years > 0)) return null;
  return r2(((last / first) ** (1 / years) - 1) * 100);
}
