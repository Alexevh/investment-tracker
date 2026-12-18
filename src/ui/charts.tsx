import { useComputedColorScheme } from '@mantine/core';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { AllocationSlice } from '../domain/types';
import { fmtMoney, fmtNum, fmtPct } from './format';
import { EmptyState } from './components';

/** Paleta categórica validada (orden fijo, nunca ciclada) con variantes para modo claro/oscuro. */
const SERIES = {
  light: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
  dark: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
};

export function useChartTheme() {
  const scheme = useComputedColorScheme('light');
  const dark = scheme === 'dark';
  return {
    series: dark ? SERIES.dark : SERIES.light,
    grid: dark ? '#2e2e2e' : '#ececec',
    axis: dark ? '#9c9c9c' : '#666666',
    surface: dark ? '#1f1f1f' : '#ffffff',
    text: dark ? '#efefef' : '#191919',
    other: dark ? '#5c5c5c' : '#b5b5b5',
  };
}

const compact = (v: number) => {
  const a = Math.abs(v);
  if (a >= 1e6) return `${fmtNum(v / 1e6, 1)}M`;
  if (a >= 1e3) return `${fmtNum(v / 1e3, 1)}k`;
  return fmtNum(v, 0);
};

function TooltipBox({ title, rows }: { title?: string; rows: { label: string; value: string; color?: string }[] }) {
  const t = useChartTheme();
  return (
    <div style={{ background: t.surface, color: t.text, border: `1px solid ${t.grid}`, borderRadius: 6, padding: '6px 10px', fontSize: 12, boxShadow: '0 2px 8px rgba(0,0,0,.12)' }}>
      {title && <div style={{ fontWeight: 600, marginBottom: 4 }}>{title}</div>}
      {rows.map((r) => (
        <div key={r.label} style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {r.color && <span style={{ width: 8, height: 8, borderRadius: 2, background: r.color }} />}
            {r.label}
          </span>
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>{r.value}</span>
        </div>
      ))}
    </div>
  );
}

/** Distribución como barras horizontales (más legible que una torta con muchas porciones). Top N + "Otros". */
export function AllocationBars({ slices, currency, top = 10, height }: { slices: AllocationSlice[]; currency: string; top?: number; height?: number }) {
  const t = useChartTheme();
  if (slices.length === 0) return <EmptyState>Sin datos</EmptyState>;
  const head = slices.slice(0, top);
  const rest = slices.slice(top);
  const base = rest.length
    ? [...head, { key: '__other', label: `Otros (${rest.length})`, value: rest.reduce((a, s) => a + s.value, 0), pct: rest.reduce((a, s) => a + s.pct, 0) }]
    : head;
  const rows = base.map((r) => ({ ...r, pctLabel: fmtPct(r.pct, { dp: 1 }) }));
  const h = height ?? Math.max(120, rows.length * 30 + 20);
  return (
    <ResponsiveContainer width="100%" height={h}>
      <BarChart data={rows} layout="vertical" margin={{ left: 8, right: 56, top: 4, bottom: 4 }} barCategoryGap={6}>
        <XAxis type="number" hide />
        <YAxis type="category" dataKey="label" width={140} tick={{ fontSize: 12, fill: t.axis }} axisLine={false} tickLine={false} />
        <Tooltip
          cursor={{ fill: t.grid, opacity: 0.5 }}
          content={({ active, payload }) =>
            active && payload?.[0] ? (
              <TooltipBox title={String(payload[0].payload.label)} rows={[{ label: 'Valor', value: fmtMoney(payload[0].payload.value, currency) }, { label: 'Peso', value: fmtPct(payload[0].payload.pct) }]} />
            ) : null
          }
        />
        <Bar dataKey="value" radius={[0, 4, 4, 0]} isAnimationActive={false}>
          <LabelList dataKey="pctLabel" position="right" style={{ fontSize: 11, fill: t.axis }} />
          {rows.map((r) => (
            <Cell key={r.key} fill={r.key === '__other' ? t.other : t.series[0]} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Proporción entre dos o pocas categorías como una barra apilada al 100 % con etiquetas. */
export function ShareBar({ slices, currency }: { slices: AllocationSlice[]; currency: string }) {
  const t = useChartTheme();
  if (slices.length === 0) return <EmptyState>Sin datos</EmptyState>;
  return (
    <div>
      <div style={{ display: 'flex', height: 18, borderRadius: 4, overflow: 'hidden', gap: 2 }}>
        {slices.map((s, i) => (
          <div key={s.key} title={`${s.label}: ${fmtMoney(s.value, currency)} (${fmtPct(s.pct)})`} style={{ width: `${s.pct}%`, background: t.series[i] }} />
        ))}
      </div>
      <div style={{ display: 'flex', gap: 16, marginTop: 8, flexWrap: 'wrap', fontSize: 13 }}>
        {slices.map((s, i) => (
          <span key={s.key} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, background: t.series[i] }} />
            {s.label}: <b>{fmtPct(s.pct, { dp: 1 })}</b> <span style={{ opacity: 0.7 }}>{fmtMoney(s.value, currency)}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

export interface SeriesDef {
  key: string;
  label: string;
}

/** Barras apiladas por período (p.ej. dividendos + primas por mes). */
export function StackedBars({ data, series, currency, xKey = 'label', height = 260 }: { data: Record<string, number | string>[]; series: SeriesDef[]; currency: string; xKey?: string; height?: number }) {
  const t = useChartTheme();
  const allZero = data.every((d) => series.every((s) => !Number(d[s.key])));
  if (data.length === 0 || allZero) return <EmptyState>Sin ingresos en el período</EmptyState>;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ left: 0, right: 8, top: 8, bottom: 0 }} barCategoryGap="25%">
        <CartesianGrid vertical={false} stroke={t.grid} />
        <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: t.axis }} axisLine={false} tickLine={false} />
        <YAxis tickFormatter={compact} tick={{ fontSize: 11, fill: t.axis }} axisLine={false} tickLine={false} width={48} />
        <Tooltip
          cursor={{ fill: t.grid, opacity: 0.5 }}
          content={({ active, payload, label }) =>
            active && payload?.length ? (
              <TooltipBox
                title={String(label)}
                rows={[
                  ...series.map((s, i) => ({ label: s.label, value: fmtMoney(Number(payload[0].payload[s.key] ?? 0), currency), color: t.series[i] })),
                  { label: 'Total', value: fmtMoney(series.reduce((a, s) => a + Number(payload[0].payload[s.key] ?? 0), 0), currency) },
                ]}
              />
            ) : null
          }
        />
        {series.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} iconType="square" iconSize={10} />}
        {series.map((s, i) => (
          <Bar key={s.key} dataKey={s.key} name={s.label} stackId="a" isAnimationActive={false} fill={t.series[i]} stroke={t.surface} strokeWidth={1} radius={i === series.length - 1 ? [4, 4, 0, 0] : 0} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Evolución temporal de un valor (una sola serie, sin leyenda). */
export function ValueLine({ data, currency, height = 260, dataKey = 'value', xKey = 'label' }: { data: Record<string, number | string | null>[]; currency: string; height?: number; dataKey?: string; xKey?: string }) {
  const t = useChartTheme();
  if (data.length === 0) return <EmptyState>Todavía no hay snapshots mensuales. Se generan automáticamente.</EmptyState>;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ left: 0, right: 12, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={t.grid} />
        <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: t.axis }} axisLine={false} tickLine={false} />
        <YAxis tickFormatter={compact} tick={{ fontSize: 11, fill: t.axis }} axisLine={false} tickLine={false} width={52} domain={[0, 'auto']} />
        <Tooltip
          cursor={{ stroke: t.axis, strokeDasharray: '3 3' }}
          content={({ active, payload, label }) =>
            active && payload?.[0] ? <TooltipBox title={String(label)} rows={[{ label: 'Valor', value: fmtMoney(Number(payload[0].value), currency), color: t.series[0] }]} /> : null
          }
        />
        <Line type="monotone" isAnimationActive={false} dataKey={dataKey} stroke={t.series[0]} strokeWidth={2} dot={{ r: 4, fill: t.series[0], stroke: t.surface, strokeWidth: 2 }} activeDot={{ r: 5 }} connectNulls />
      </LineChart>
    </ResponsiveContainer>
  );
}
