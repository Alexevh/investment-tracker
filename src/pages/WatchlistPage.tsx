import { useMemo, useState } from 'react';
import { ActionIcon, Badge, Box, Button, ColorSwatch, Group, Modal, NumberInput, SegmentedControl, Select, SimpleGrid, Stack, Text, TextInput, Textarea, Tooltip } from '@mantine/core';
import { IconAlertTriangle, IconBell, IconEdit, IconPlus, IconTrash } from '@tabler/icons-react';
import { useData } from '../app/DataContext';
import { useValuation } from '../hooks/useAppData';
import { deleteWatchItem, saveWatchItem } from '../db/repositories';
import { ALERT_TYPE_LABEL, evaluateWatch, targetDiffPct, watchZone, type WatchEvaluation, type WatchZone } from '../domain/watchlist';
import { sum } from '../domain/money';
import type { WatchAlertType, WatchItem } from '../domain/types';
import { CurrencyInput, EmptyState, KpiCard, PageHeader, QuoteAge, SectionCard, TickerInput, confirmDelete, notifyError, notifyOk } from '../ui/components';
import { ApiQuotaSection } from '../ui/ApiQuota';
import { DataTable, type Column } from '../ui/DataTable';
import { useUiStore, type WatchView } from '../store/uiStore';
import { AnalysisModal, VerdictBadge, analysisFor } from './IntrinsicAnalysis';
import { fmtPct, fmtPrice, fmtQty } from '../ui/format';

function WatchModal({ draft, onClose, onSaved }: { draft: Partial<WatchItem>; onClose: () => void; onSaved?: (w: WatchItem) => void }) {
  const data = useData();
  const [f, setF] = useState({
    ticker: draft.ticker ?? '',
    name: draft.name ?? '',
    targetPrice: (draft.targetPrice ? draft.targetPrice : '') as number | string,
    currency: draft.currency ?? 'USD',
    alertType: draft.alertType ?? ('BELOW' as WatchAlertType),
    tolerancePct: (draft.tolerancePct ?? 1) as number | string,
    comments: draft.comments ?? '',
  });
  const set = (p: Partial<typeof f>) => setF((s) => ({ ...s, ...p }));
  const quote = data.quotes.get(f.ticker.toUpperCase());
  const ev = Number(f.targetPrice) > 0 ? evaluateWatch({ targetPrice: Number(f.targetPrice), alertType: f.alertType, tolerancePct: Number(f.tolerancePct || 0) }, quote?.price) : null;
  const submit = async () => {
    try {
      const w = await saveWatchItem({ id: draft.id, createdAt: draft.createdAt, ticker: f.ticker, name: f.name || f.ticker, targetPrice: Number(f.targetPrice || 0), currency: f.currency, alertType: f.alertType, tolerancePct: Number(f.tolerancePct || 0), comments: f.comments || undefined });
      notifyOk(draft.id ? 'Seguimiento guardado' : 'Empresa agregada. Calculando el análisis de valor…');
      onClose();
      if (!draft.id) onSaved?.(w);
    } catch (e) {
      notifyError(e);
    }
  };
  return (
    <Modal opened onClose={onClose} title={draft.id ? 'Editar seguimiento' : 'Agregar a la watchlist'} size="lg">
      <Stack>
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <TickerInput required instruments={data.instruments} value={f.ticker} onChange={(v) => set({ ticker: v })} onPick={(i) => set({ name: i.name, currency: i.currency })} />
          <TextInput label="Empresa" value={f.name} onChange={(e) => set({ name: e.currentTarget.value })} />
          <NumberInput label="Precio objetivo de la alerta" min={0} decimalScale={4} decimalSeparator="," thousandSeparator="." value={f.targetPrice} onChange={(v) => set({ targetPrice: v })} description={`${quote ? `Cotización actual: ${fmtPrice(quote.price)}. ` : ''}Opcional: podés dejarlo vacío y usar el precio que sugiere el análisis.`} />
          <CurrencyInput required value={f.currency} onChange={(v) => set({ currency: v })} />
          <Select label="Alerta" data={(Object.keys(ALERT_TYPE_LABEL) as WatchAlertType[]).map((k) => ({ value: k, label: ALERT_TYPE_LABEL[k] }))} value={f.alertType} onChange={(v) => set({ alertType: (v as WatchAlertType) ?? 'BELOW' })} />
          <NumberInput label="Tolerancia para “alcanzado” (%)" min={0} max={50} decimalScale={2} decimalSeparator="," value={f.tolerancePct} onChange={(v) => set({ tolerancePct: v })} description="Se considera alcanzado si la diferencia es menor o igual" />
        </SimpleGrid>
        <Textarea label="Comentarios" value={f.comments} onChange={(e) => set({ comments: e.currentTarget.value })} />
        {ev && ev.state !== 'NO_PRICE' && (
          <Text size="sm">
            Hoy: {ev.message} ({fmtPct(ev.diffPct, { sign: true })}) → {ev.state === 'TRIGGERED' ? <b>la alerta estaría activa</b> : 'en espera'}
          </Text>
        )}
        <Group justify="flex-end">
          <Button onClick={submit}>Guardar</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

function StateBadge({ ev }: { ev: WatchEvaluation }) {
  if (ev.state === 'NO_TARGET') return <Badge miw="max-content" color="gray" variant="outline">Sin alerta</Badge>;
  if (ev.state === 'NO_PRICE') return <Badge miw="max-content" color="gray" variant="light">Sin cotización</Badge>;
  if (ev.state === 'TRIGGERED')
    return (
      <Badge miw="max-content" color="orange" leftSection={<IconBell size={12} />}>
        {ev.position === 'REACHED' ? 'Objetivo alcanzado' : ev.position === 'BELOW' ? 'Por debajo del objetivo' : 'Por encima del objetivo'}
      </Badge>
    );
  return (
    <Badge miw="max-content" color="gray" variant="outline">
      En espera · {ev.position === 'BELOW' ? 'por debajo' : ev.position === 'ABOVE' ? 'por encima' : 'alcanzado'}
    </Badge>
  );
}

const ZONES: { zone: WatchZone; color: string; title: string }[] = [
  { zone: 'HIT', color: 'green', title: 'En el objetivo o por debajo' },
  { zone: 'NEAR', color: 'yellow', title: 'Cerca del objetivo' },
  { zone: 'FAR', color: 'red', title: 'Lejos del objetivo' },
  { zone: 'NONE', color: 'gray', title: 'Sin objetivo o sin cotización' },
];

export function WatchlistPage() {
  const { watchView, setWatchView, collapsedZones, toggleZone, watchNearPct, setWatchNearPct } = useUiStore();
  const byAnalysis = watchView === 'analysis';
  const data = useData();
  const v = useValuation(data, null);
  const [draft, setDraft] = useState<Partial<WatchItem> | null>(null);
  const [analysis, setAnalysis] = useState<WatchItem | null>(null);

  const held = useMemo(() => {
    const m = new Map<string, number>();
    v?.positions.forEach((p) => m.set(p.ticker, sum([m.get(p.ticker) ?? 0, p.quantity])));
    return m;
  }, [v]);

  const rows = data.watchlist.map((w) => {
    const q = data.quotes.get(w.ticker);
    const an = analysisFor(data, w.ticker);
    return { w, q, ev: evaluateWatch(w, q?.price), an, anDiffPct: targetDiffPct(q?.price, an?.target), currencyMismatch: !!(q?.currency && q.currency !== w.currency) };
  });
  // El objetivo del análisis es el valor estimado de la acción: lo favorable es cotizar por debajo, sea cual sea la alerta.
  const zoneOf = (r: (typeof rows)[number]) => (byAnalysis ? watchZone('BELOW', r.anDiffPct, watchNearPct) : watchZone(r.w.alertType, r.ev.diffPct, watchNearPct));
  const triggered = rows.filter((r) => r.ev.state === 'TRIGGERED');
  const columns: Column<(typeof rows)[number]>[] = [
    { key: 't', header: 'Ticker', render: (r) => <b>{r.w.ticker}</b>, sort: (r) => r.w.ticker },
    { key: 'n', header: 'Empresa', render: (r) => r.w.name, sort: (r) => r.w.name },
    {
      key: 'held',
      header: 'Portfolio',
      render: (r) => (held.has(r.w.ticker) ? <Badge variant="light" color="blue" size="sm">{fmtQty(held.get(r.w.ticker))} acc.</Badge> : <Text size="xs" c="dimmed">No</Text>),
      sort: (r) => held.get(r.w.ticker) ?? 0,
    },
    {
      key: 'p',
      header: 'Precio actual',
      align: 'right',
      render: (r) => (
        <Group gap={6} justify="flex-end" wrap="nowrap">
          <QuoteAge quote={r.q} staleAfterMinutes={data.settings.staleAfterMinutes} />
          {r.currencyMismatch && (
            <Tooltip label={`El proveedor cotiza en ${r.q?.currency} y el objetivo está en ${r.w.currency}`}>
              <IconAlertTriangle size={14} color="var(--mantine-color-yellow-6)" />
            </Tooltip>
          )}
          <span>{fmtPrice(r.q?.price, r.q?.currency ?? r.w.currency)}</span>
        </Group>
      ),
      sort: (r) => r.q?.price,
    },
    {
      key: 'an',
      header: 'Valor intrínseco',
      render: (r) => <VerdictBadge an={r.an} currency={r.q?.currency ?? r.w.currency} onClick={() => setAnalysis(r.w)} />,
      sort: (r) => r.an?.upsidePct ?? -Infinity,
    },
    ...(byAnalysis ? [{ key: 'da', header: 'Dif. con el análisis', align: 'right', render: (r) => fmtPct(r.anDiffPct, { sign: true }), sort: (r) => r.anDiffPct } satisfies Column<(typeof rows)[number]>] : []),
    { key: 'tg', header: 'Objetivo alerta', align: 'right', render: (r) => (r.w.targetPrice > 0 ? fmtPrice(r.w.targetPrice, r.w.currency) : '—'), sort: (r) => r.w.targetPrice },
    { key: 'd', header: byAnalysis ? 'Dif. con mi objetivo' : 'Diferencia', align: 'right', render: (r) => fmtPct(r.ev.diffPct, { sign: true }), sort: (r) => r.ev.diffPct },
    { key: 'type', header: 'Alerta', render: (r) => <Text size="xs" c="dimmed">{r.w.alertType === 'BELOW' ? '≤ objetivo' : r.w.alertType === 'ABOVE' ? '≥ objetivo' : `± ${r.w.tolerancePct}%`}</Text> },
    { key: 'state', header: 'Estado', render: (r) => <StateBadge ev={r.ev} />, sort: (r) => (r.ev.state === 'TRIGGERED' ? 2 : r.ev.state === 'WAITING' ? 1 : 0) },
    { key: 'c', header: 'Comentarios', render: (r) => <Text size="xs" c="dimmed" maw={220} truncate>{r.w.comments}</Text> },
    {
      key: 'act',
      header: '',
      render: (r) => (
        <Group gap={2} wrap="nowrap">
          <ActionIcon size="sm" variant="subtle" color="gray" onClick={() => setDraft(r.w)} aria-label="Editar">
            <IconEdit size={14} />
          </ActionIcon>
          <ActionIcon size="sm" variant="subtle" color="red" onClick={() => confirmDelete(`${r.w.ticker} de la watchlist`, () => deleteWatchItem(r.w.id))} aria-label="Eliminar">
            <IconTrash size={14} />
          </ActionIcon>
        </Group>
      ),
    },
  ];
  const notInWatch = [...held.keys()].filter((t) => !data.watchlist.some((w) => w.ticker === t));

  return (
    <>
      <PageHeader
        title="Watchlist"
        description="Seguimiento de empresas y precios objetivo, estén o no en el portfolio. Las alertas se evalúan mientras la aplicación está abierta."
        actions={
          <Button leftSection={<IconPlus size={16} />} onClick={() => setDraft({})}>
            Agregar
          </Button>
        }
      />
      <SimpleGrid cols={{ base: 2, md: 4 }} mb="md">
        <KpiCard label="En seguimiento" value={rows.length} />
        <KpiCard label="Alertas activas" value={triggered.length} color={triggered.length ? 'orange.7' : undefined} />
        <KpiCard label="Sin cotización" value={rows.filter((r) => r.ev.state === 'NO_PRICE').length} />
        <KpiCard label="En portfolio" value={rows.filter((r) => held.has(r.w.ticker)).length} />
      </SimpleGrid>
      <Box mb="md">
        <ApiQuotaSection />
      </Box>
      {rows.length === 0 ? (
        <EmptyState>La watchlist está vacía. Agregá empresas que quieras monitorear.</EmptyState>
      ) : (
        <Stack gap="md">
          <Group gap="lg">
            <SegmentedControl
              size="xs"
              value={watchView}
              onChange={(x) => setWatchView(x as WatchView)}
              data={[
                { value: 'list', label: 'Lista' },
                { value: 'target', label: 'Por mi objetivo' },
                { value: 'analysis', label: 'Por objetivo del análisis' },
              ]}
              aria-label="Vista de la watchlist"
            />
            {watchView !== 'list' && (
              <Group gap="xs">
                <Text size="sm">“Cerca” es hasta</Text>
                <NumberInput
                  size="xs"
                  w={80}
                  min={0.1}
                  max={100}
                  decimalScale={1}
                  decimalSeparator=","
                  suffix=" %"
                  defaultValue={watchNearPct}
                  onChange={(x) => Number(x) > 0 && setWatchNearPct(Number(x))}
                  aria-label="Distancia máxima al objetivo para considerarlo cerca"
                />
                <Text size="sm">de distancia al objetivo</Text>
              </Group>
            )}
          </Group>
          {watchView === 'list' && (
            <DataTable
              rows={rows}
              rowKey={(r) => r.w.id}
              initialSort={{ key: 'state', dir: 'desc' }}
              rowStyle={(r) => (r.ev.state === 'TRIGGERED' ? { background: 'var(--mantine-color-orange-light)' } : undefined)}
              columns={columns}
            />
          )}
          {watchView !== 'list' && ZONES.map(({ zone, color, title }) => {
            const group = rows.filter((r) => zoneOf(r) === zone);
            if (zone === 'NONE' && group.length === 0) return null;
            return (
              <SectionCard
                key={zone}
                collapsed={collapsedZones.includes(zone)}
                onToggle={() => toggleZone(zone)}
                title={
                  <Group gap="xs">
                    <ColorSwatch size={12} color={`var(--mantine-color-${color}-6)`} withShadow={false} />
                    <span>{zone === 'NONE' && byAnalysis ? 'Sin análisis o sin cotización' : title}</span>
                    <Badge variant="light" color={color} size="sm">
                      {group.length}
                    </Badge>
                  </Group>
                }
                description={
                  zone === 'HIT' && !byAnalysis && group.some((r) => r.w.alertType === 'ABOVE')
                    ? 'En las alertas “≥ objetivo” cuenta al revés: el precio está en el objetivo o por encima.'
                    : undefined
                }
              >
                {group.length ? (
                  <DataTable key={watchView} rows={group} rowKey={(r) => r.w.id} initialSort={{ key: byAnalysis ? 'da' : 'd', dir: 'asc' }} columns={columns} />
                ) : (
                  <Text size="sm" c="dimmed">
                    Ninguna empresa en este grupo.
                  </Text>
                )}
              </SectionCard>
            );
          })}
        </Stack>
      )}
      {notInWatch.length > 0 && (
        <Group mt="md" gap="xs">
          <Text size="sm" c="dimmed">
            Agregar una alerta para una posición del portfolio:
          </Text>
          {notInWatch.map((t) => {
            const inst = data.instruments.find((i) => i.ticker === t);
            return (
              <Button key={t} size="compact-xs" variant="light" onClick={() => setDraft({ ticker: t, name: inst?.name, currency: inst?.currency })}>
                {t}
              </Button>
            );
          })}
        </Group>
      )}
      {draft && <WatchModal draft={draft} onClose={() => setDraft(null)} onSaved={setAnalysis} />}
      {analysis && <AnalysisModal ticker={analysis.ticker} item={data.watchlist.find((w) => w.id === analysis.id) ?? analysis} onClose={() => setAnalysis(null)} />}
    </>
  );
}
