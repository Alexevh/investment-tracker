import { cagrPct } from './intrinsic';
import type { Fundamentals, FundamentalsData, QualityData } from './types';

/**
 * Calidad del negocio y alertas. Complementa a los modelos de valor intrínseco: no cambia el
 * precio objetivo, señala qué conviene investigar antes de confiar en él.
 * Los umbrales son criterios orientativos, no reglas contables.
 */

type Report = Record<string, unknown>;

export type CheckStatus = 'OK' | 'WARN' | 'NO_DATA';

export interface QualityCheck {
  id: 'earnings' | 'fcf' | 'cashConversion' | 'dividend' | 'roic' | 'profitMargin' | 'grossMargin' | 'growth' | 'acquisitions';
  name: string;
  status: CheckStatus;
  /** Números comparados. */
  detail: string;
  /** Qué significa o qué conviene averiguar. */
  note: string;
}

/** Ganancia o FCF de 12 meses ÷ promedio de 5 años a partir del cual el salto merece explicación. */
const JUMP_UP = 2;
const JUMP_DOWN = 0.7;
/** FCF mínimo respecto de la ganancia neta. */
const MIN_CASH_CONVERSION = 0.7;
/** Dividendo ÷ FCF a partir del cual conviene revisar si es sostenible, en %. */
const HIGH_PAYOUT = 50;
/** Caída relativa de márgenes y ROIC frente a su promedio de 5 años que se señala. */
const RATIO_DROP = 0.8;
/** Adquisiciones relevantes (% de los ingresos) con crecimiento bajo (% anual). */
const BIG_ACQUISITIONS = 10;
const LOW_GROWTH = 5;

const DAY = 86_400_000;
const num = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
};
const pctOf = (a: number | undefined, b: number | undefined) => (a !== undefined && b !== undefined && b > 0 ? (a / b) * 100 : undefined);

/** Suma de `count` trimestres consecutivos desde `from` (0 = último); undefined si falta alguno. */
function sumQuarters(rows: Report[], from: number, count: number, get: (r: Report) => number | undefined): number | undefined {
  const w = rows.slice(from, from + count);
  if (w.length < count) return undefined;
  const span = (Date.parse(String(w[0].fiscalDateEnding)) - Date.parse(String(w[count - 1].fiscalDateEnding))) / DAY;
  if (!(Math.abs(span - (count - 1) * 91.3) < 45)) return undefined;
  let total = 0;
  for (const r of w) {
    const v = get(r);
    if (v === undefined) return undefined;
    total += v;
  }
  return total;
}

const field = (k: string) => (r: Report) => num(r[k]);
const quarters = (body: Report | undefined): Report[] =>
  [...((body?.quarterlyReports as Report[] | undefined) ?? [])].sort((a, b) => String(b.fiscalDateEnding).localeCompare(String(a.fiscalDateEnding)));

const compact = (d: QualityData): QualityData => Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined)) as QualityData;

/**
 * Métricas a partir de los estados contables trimestrales (formato de Alpha Vantage).
 * Cada estado es opcional: se calcula lo que permitan los datos.
 */
export function qualityFromStatements(s: { cashFlow?: Report; income?: Report; balance?: Report }): QualityData {
  const cf = quarters(s.cashFlow);
  const inc = quarters(s.income);
  const bal = quarters(s.balance);
  const avg5 = (rows: Report[], get: (r: Report) => number | undefined) => {
    const t = sumQuarters(rows, 0, 20, get);
    return t === undefined ? undefined : t / 5;
  };
  const ttm = (rows: Report[], get: (r: Report) => number | undefined) => sumQuarters(rows, 0, 4, get);

  const fcf = (r: Report) => {
    const ocf = num(r.operatingCashflow);
    const capex = num(r.capitalExpenditures);
    return ocf === undefined || capex === undefined ? undefined : ocf - Math.abs(capex);
  };
  const dividends = (r: Report) => {
    const d = num(r.dividendPayout);
    return d === undefined ? undefined : Math.abs(d);
  };
  const niRows = inc.length ? inc : cf;
  const ni = field('netIncome');
  const revenue = field('totalRevenue');
  const revenueTtm = ttm(inc, revenue);
  const revenue5y = avg5(inc, revenue);
  const growth = (years: number) => {
    // Sin huecos en el medio: si falta un trimestre, el desplazamiento no equivale a años.
    if (sumQuarters(inc, 0, years * 4 + 4, () => 0) === undefined) return undefined;
    const past = sumQuarters(inc, years * 4, 4, revenue);
    return revenueTtm === undefined || past === undefined ? undefined : (cagrPct(past, revenueTtm, years) ?? undefined);
  };

  // ROIC = resultado operativo después de impuestos / (patrimonio neto + deuda).
  const nopat = (count: number) => {
    const op = sumQuarters(inc, 0, count, field('operatingIncome'));
    const pre = sumQuarters(inc, 0, count, field('incomeBeforeTax'));
    const tax = sumQuarters(inc, 0, count, field('incomeTaxExpense'));
    if (op === undefined || pre === undefined || tax === undefined) return undefined;
    const rate = pre > 0 ? Math.min(0.35, Math.max(0, tax / pre)) : 0;
    return (op * (1 - rate)) / (count / 4);
  };
  const capital = (idx: number[]) => {
    if (sumQuarters(bal, 0, idx[idx.length - 1] + 1, () => 0) === undefined) return undefined;
    let total = 0;
    for (const i of idx) {
      const eq = num(bal[i]?.totalShareholderEquity);
      const debt = num(bal[i]?.shortLongTermDebtTotal);
      if (eq === undefined || debt === undefined || eq + debt <= 0) return undefined;
      total += eq + debt;
    }
    return total / idx.length;
  };
  // Un salto de un trimestre a otro indica un split sin ajustar (o una emisión enorme): no es comparable.
  const shares = bal.slice(0, 21).map((r) => num(r.commonStockSharesOutstanding));
  const sharesChange = () => {
    if (sumQuarters(bal, 0, 21, () => 0) === undefined) return undefined;
    for (let i = 0; i < 20; i++) {
      const a = shares[i];
      const b = shares[i + 1];
      if (!a || !b || a / b > 1.4 || a / b < 0.7) return undefined;
    }
    return (shares[0]! / shares[20]! - 1) * 100;
  };
  const yearAgo5 = (rows: Report[], get: (r: Report) => number | undefined) => (sumQuarters(rows, 0, 24, () => 0) === undefined ? undefined : sumQuarters(rows, 20, 4, get));
  const goodwillNow = num(bal[0]?.goodwill);
  const goodwillThen = sumQuarters(bal, 0, 21, () => 0) === undefined ? undefined : num(bal[20].goodwill);
  const goodwillChange = goodwillNow !== undefined && goodwillThen !== undefined ? goodwillNow - goodwillThen : undefined;

  /** Total de `years` años sobre los ingresos del mismo período, en %. */
  const margin = (rows: Report[], get: (r: Report) => number | undefined, years: number) => pctOf(sumQuarters(rows, 0, years * 4, get), sumQuarters(inc, 0, years * 4, revenue));

  return compact({
    netIncomeTtm: ttm(niRows, ni),
    netIncome5y: avg5(niRows, ni),
    fcfTtm: ttm(cf, fcf),
    fcf5y: avg5(cf, fcf),
    dividendsTtm: ttm(cf, dividends),
    dividends5y: avg5(cf, dividends),
    profitMarginTtm: pctOf(ttm(inc, ni), revenueTtm),
    profitMargin5y: pctOf(avg5(inc, ni), revenue5y),
    grossMarginTtm: pctOf(ttm(inc, field('grossProfit')), revenueTtm),
    grossMargin5y: pctOf(avg5(inc, field('grossProfit')), revenue5y),
    roicTtm: pctOf(nopat(4), capital([0, 4])),
    roic5y: pctOf(nopat(20), capital([0, 4, 8, 12, 16, 20])),
    revenueGrowth3y: growth(3),
    revenueGrowth5y: growth(5),
    revenueGrowth10y: growth(10),
    goodwillChangePct: pctOf(goodwillChange, revenueTtm),
    revenueTtm,
    revenue5y,
    netIncome5yAgo: yearAgo5(niRows, ni),
    fcf5yAgo: yearAgo5(cf, fcf),
    sharesOutstanding: shares[0] || undefined,
    sharesChange5yPct: sharesChange(),
    revenueGrowth1y: growth(1),
    profitMargin10y: margin(inc, ni, 10),
    roic10y: pctOf(nopat(40), capital([0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40])),
    fcfMarginTtm: margin(cf, fcf, 1),
    fcfMargin5y: margin(cf, fcf, 5),
    fcfMargin10y: margin(cf, fcf, 10),
    longTermDebt: num(bal[0]?.longTermDebtNoncurrent) ?? num(bal[0]?.longTermDebt) ?? num(bal[0]?.shortLongTermDebtTotal),
  });
}

/** Métricas que se comparan entre sí: se toman siempre de una misma fuente. */
const GROUPS: (keyof QualityData)[][] = [
  ['netIncomeTtm', 'netIncome5y', 'fcfTtm', 'fcf5y', 'dividendsTtm', 'dividends5y', 'netIncome5yAgo', 'fcf5yAgo'],
  ['profitMarginTtm', 'profitMargin5y', 'profitMargin10y'],
  ['grossMarginTtm', 'grossMargin5y'],
  ['roicTtm', 'roic5y', 'roic10y'],
  ['revenueGrowth1y', 'revenueGrowth3y', 'revenueGrowth5y', 'revenueGrowth10y'],
  ['fcfMarginTtm', 'fcfMargin5y', 'fcfMargin10y'],
  ['goodwillChangePct'],
  ['revenueTtm', 'revenue5y', 'sharesOutstanding', 'sharesChange5yPct', 'longTermDebt'],
];

/** Los estados contables tienen prioridad; lo que no cubran se completa con el proveedor de ratios. */
export function effectiveQuality(f: Pick<Fundamentals, 'quality' | 'statements'> | undefined): QualityData {
  const out: QualityData = {};
  for (const g of GROUPS) {
    const count = (d: QualityData | undefined) => g.filter((k) => d?.[k] !== undefined).length;
    const src = count(f?.statements?.data) >= count(f?.quality) ? f?.statements?.data : f?.quality;
    for (const k of g) if (src?.[k] !== undefined) out[k] = src[k];
  }
  return out;
}

const f1 = (n: number) => n.toLocaleString('es-ES', { maximumFractionDigits: 1, useGrouping: 'always' } as Intl.NumberFormatOptions);
const pct = (n: number) => `${f1(n)} %`;
const mill = (n: number) => `${f1(n / 1e6)} M`;

export function qualityChecks(q: QualityData, inputs: FundamentalsData, opts: { reit?: boolean } = {}): QualityCheck[] {
  const noData = (id: QualityCheck['id'], name: string): QualityCheck => ({ id, name, status: 'NO_DATA', detail: '—', note: 'Sin datos suficientes' });

  const jump = (id: 'earnings' | 'fcf', name: string, now: number | undefined, avg: number | undefined): QualityCheck => {
    if (now === undefined || avg === undefined) return noData(id, name);
    const base = { id, name, detail: `12 meses: ${mill(now)} · promedio 5 años: ${mill(avg)}` };
    if (now <= 0) return { ...base, status: 'WARN', note: 'Negativo en los últimos 12 meses: ¿es algo puntual o un deterioro?' };
    if (avg <= 0) return { ...base, status: 'WARN', note: 'Positivo ahora, pero negativo en promedio: ¿la mejora es sostenible?' };
    if (now >= avg * JUMP_UP) return { ...base, status: 'WARN', note: 'Muy por encima del promedio: ¿es sostenible o fue algo puntual? Puede inflar el precio objetivo.' };
    if (now <= avg * JUMP_DOWN) return { ...base, status: 'WARN', note: 'Muy por debajo del promedio: ¿es algo puntual o un deterioro?' };
    return { ...base, status: 'OK', note: now >= avg ? 'En línea o por encima de su promedio' : 'Algo por debajo de su promedio' };
  };

  const ratio = (id: 'roic' | 'profitMargin' | 'grossMargin', name: string, now: number | undefined, avg: number | undefined): QualityCheck => {
    if (now === undefined || avg === undefined) return noData(id, name);
    const base = { id, name, detail: `12 meses: ${pct(now)} · 5 años: ${pct(avg)}` };
    if (now <= 0) return { ...base, status: 'WARN', note: 'Negativo en los últimos 12 meses' };
    if (now < avg * RATIO_DROP) return { ...base, status: 'WARN', note: 'Cayó con fuerza frente a su promedio: ¿qué cambió en el negocio?' };
    return { ...base, status: 'OK', note: now >= avg ? 'Igual o mejor que su promedio' : 'Cerca de su promedio' };
  };

  const cashConversion = (): QualityCheck => {
    const id = 'cashConversion';
    const name = 'FCF frente a ganancia neta';
    const five = q.netIncome5y !== undefined && q.fcf5y !== undefined;
    const income = five ? q.netIncome5y : q.netIncomeTtm;
    const cash = five ? q.fcf5y : q.fcfTtm;
    if (income === undefined || cash === undefined) return noData(id, name);
    const base = { id, name, detail: `${five ? 'Promedio 5 años' : '12 meses'}: FCF ${mill(cash)} · ganancia ${mill(income)}` } as const;
    if (cash <= 0) return { ...base, status: 'WARN', note: 'El negocio no genera caja libre' };
    if (income > 0 && cash < income * MIN_CASH_CONVERSION) return { ...base, status: 'WARN', note: 'La ganancia contable no se convierte en caja: investigá por qué' };
    return { ...base, status: 'OK', note: 'La ganancia está respaldada por caja' };
  };

  const dividend = (): QualityCheck => {
    const id = 'dividend';
    const name = 'Dividendos sobre FCF';
    const { dividendPerShare: dps, fcfPerShare: fps } = inputs;
    if (dps === 0 || (dps === undefined && q.dividendsTtm === 0)) return { id, name, status: 'OK', detail: 'No paga dividendos', note: '—' };
    // Se prefieren los datos por acción: incluyen las correcciones del usuario.
    const perShare = dps !== undefined && fps !== undefined;
    const paid = perShare ? dps : q.dividendsTtm;
    const cash = perShare ? fps : q.fcfTtm;
    if (paid === undefined || cash === undefined) return noData(id, name);
    if (cash <= 0) return { id, name, status: 'WARN', detail: 'FCF negativo', note: 'Paga dividendos sin generar caja libre' };
    const p = (paid / cash) * 100;
    const p5 = q.dividends5y !== undefined && q.fcf5y !== undefined && q.fcf5y > 0 ? (q.dividends5y / q.fcf5y) * 100 : undefined;
    const base = { id, name, detail: `Actual: ${pct(p)}${p5 !== undefined ? ` · 5 años: ${pct(p5)}` : ''}` } as const;
    if (p > 100) return { ...base, status: 'WARN', note: 'El dividendo no está cubierto por la caja libre' };
    if (p > HIGH_PAYOUT) return { ...base, status: 'WARN', note: `Más del ${HIGH_PAYOUT} %: verificá que pueda sostenerlo en épocas malas` };
    return { ...base, status: 'OK', note: 'Cubierto con holgura' };
  };

  const { revenueGrowth3y: g3, revenueGrowth5y: g5, revenueGrowth10y: g10 } = q;
  const growth = (): QualityCheck => {
    const id = 'growth';
    const name = 'Crecimiento de ingresos';
    const known = [
      ['3 años', g3],
      ['5 años', g5],
      ['10 años', g10],
    ].filter((x): x is [string, number] => x[1] !== undefined);
    if (!known.length) return noData(id, name);
    const base = { id, name, detail: `${known.map(([l, v]) => `${l}: ${pct(v)}`).join(' · ')} anual` } as const;
    if (known[0][1] < 0) return { ...base, status: 'WARN', note: 'Los ingresos se están achicando' };
    if (g3 === undefined || g5 === undefined || g10 === undefined) return { ...base, status: 'OK', note: 'Faltan períodos para ver si acelera o se frena' };
    if (g10 > g5 && g5 > g3) return { ...base, status: 'WARN', note: 'El crecimiento se está frenando: ¿por qué?' };
    if (g3 > g5 && g5 > g10) return { ...base, status: 'OK', note: 'El crecimiento se está acelerando: ¿qué lo impulsa?' };
    return { ...base, status: 'OK', note: 'Sin una tendencia clara de freno' };
  };

  const acquisitions = (): QualityCheck => {
    const id = 'acquisitions';
    const name = 'Adquisiciones (aprox.)';
    const gw = q.goodwillChangePct;
    if (gw === undefined) return noData(id, name);
    const base = { id, name, detail: `Aumento del goodwill en 5 años: ${pct(gw)} de los ingresos anuales` } as const;
    if (gw <= BIG_ACQUISITIONS) return { ...base, status: 'OK', note: 'Sin señales de grandes compras de empresas' };
    if (g5 !== undefined && g5 < LOW_GROWTH) return { ...base, status: 'WARN', note: 'Compra empresas y aun así crece poco: señal de alerta' };
    return { ...base, status: 'OK', note: 'Parte del crecimiento viene de comprar empresas' };
  };

  const margins = [ratio('profitMargin', 'Margen neto', q.profitMarginTtm, q.profitMargin5y), ratio('grossMargin', 'Margen bruto', q.grossMarginTtm, q.grossMargin5y)];
  // En los REITs la depreciación distorsiona ganancia, FCF y ROIC; el payout se mide sobre FFO/AFFO en su modelo.
  if (opts.reit) return [growth(), margins[1]];
  return [
    jump('earnings', 'Ganancia neta', q.netIncomeTtm, q.netIncome5y),
    jump('fcf', 'Flujo de caja libre', q.fcfTtm, q.fcf5y),
    cashConversion(),
    dividend(),
    ratio('roic', 'ROIC', q.roicTtm, q.roic5y),
    ...margins,
    growth(),
    acquisitions(),
  ];
}
