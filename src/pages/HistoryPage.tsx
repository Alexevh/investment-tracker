import { useEffect, useMemo, useState } from 'react';
import { Alert, Badge, Button, Grid, Group, Modal, NumberInput, ScrollArea, SimpleGrid, Stack, Table, Tabs, Text, Textarea, Timeline } from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconCamera, IconLock, IconLockOpen, IconTool } from '@tabler/icons-react';
import { useData } from '../app/DataContext';
import { closeSnapshotNow, correctSnapshot, deleteSnapshot, firstLedgerPeriod, reconstructSnapshot, saveCurrentSnapshotNow } from '../services/snapshotService';
import { currentPeriod, periodLabel, periodRange, periodShortLabel, prevPeriod } from '../domain/dates';
import { D, toNum } from '../domain/money';
import type { PeriodKey, Snapshot } from '../domain/types';
import { KpiCard, PageHeader, Pnl, SectionCard, Warn, confirmDelete, notifyError, notifyOk } from '../ui/components';
import { DataTable } from '../ui/DataTable';
import { AllocationBars, ValueLine } from '../ui/charts';
import { fmtDate, fmtDateTime, fmtMoney, fmtMulti, fmtPct, fmtPrice, fmtQty } from '../ui/format';

const SOURCE_LABEL: Record<Snapshot['source'], string> = { AUTO: 'Automático', MANUAL: 'Manual', RECONSTRUCTED: 'Reconstruido' };

function CorrectionModal({ snapshot, onClose }: { snapshot: Snapshot; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const tickers = [...new Set(snapshot.positions.map((p) => p.ticker))].sort();
  const [prices, setPrices] = useState<Record<string, number | string>>({});
  const submit = async () => {
    try {
      const overrides = Object.fromEntries(Object.entries(prices).filter(([, v]) => v !== '' && Number(v) > 0).map(([k, v]) => [k, Number(v)]));
      await correctSnapshot(snapshot.id, reason, overrides);
      notifyOk('Snapshot corregido. La corrección quedó registrada.');
      onClose();
    } catch (e) {
      notifyError(e);
    }
  };
  return (
    <Modal opened onClose={onClose} title={`Corregir snapshot · ${periodLabel(snapshot.id)}`} size="lg">
      <Stack>
        <Alert color="yellow" variant="light">
          Los snapshots cerrados son registros históricos. Una corrección recalcula la composición con las operaciones registradas hasta el {fmtDate(snapshot.periodEnd)} (incluidas las cargadas después del cierre), conserva los precios congelados salvo los que corrijas abajo y queda registrada con su motivo.
        </Alert>
        <Textarea label="Motivo de la corrección" required value={reason} onChange={(e) => setReason(e.currentTarget.value)} placeholder="Ej.: se cargó tarde una compra del 28/11" />
        <Text size="sm" fw={500}>
          Corregir precios de cierre (opcional)
        </Text>
        <SimpleGrid cols={3}>
          {tickers.map((t) => {
            const p = snapshot.positions.find((x) => x.ticker === t);
            return <NumberInput key={t} size="xs" label={t} placeholder={p?.price !== null && p?.price !== undefined ? String(p.price) : 'sin precio'} min={0} decimalScale={6} decimalSeparator="," value={prices[t] ?? ''} onChange={(v) => setPrices({ ...prices, [t]: v })} />;
          })}
        </SimpleGrid>
        <Group justify="flex-end">
          <Button onClick={submit} disabled={!reason.trim()}>
            Aplicar corrección
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

function SnapshotDetail({ snapshot, onClose, onCorrect }: { snapshot: Snapshot; onClose: () => void; onCorrect: () => void }) {
  const data = useData();
  const rc = snapshot.reportingCurrency;
  const s = snapshot;
  const accName = (id: string) => s.accounts.find((a) => a.accountId === id)?.accountName ?? data.accounts.find((a) => a.id === id)?.name ?? '—';
  return (
    <Modal opened onClose={onClose} size="90%" title={<Group gap="xs"><Text fw={700}>{periodLabel(s.id)}</Text><Badge color={s.status === 'CLOSED' ? 'gray' : 'blue'} leftSection={s.status === 'CLOSED' ? <IconLock size={12} /> : <IconLockOpen size={12} />}>{s.status === 'CLOSED' ? 'Cerrado' : 'Abierto (mes en curso)'}</Badge><Badge variant="outline" color="gray">{SOURCE_LABEL[s.source]}</Badge></Group>}>
      <Stack>
        <Text size="xs" c="dimmed">
          Estado al {fmtDate(s.periodEnd)} · generado {fmtDateTime(s.generatedAt)}
          {s.closedAt && ` · cerrado ${fmtDateTime(s.closedAt)}`} · moneda de reporte {rc}
        </Text>
        {s.source === 'RECONSTRUCTED' && <Warn>Snapshot reconstruido: la composición es exacta (ledger al cierre del mes) pero los precios no son los históricos de ese mes. Podés corregirlos.</Warn>}
        {(s.totals.missingQuotes.length > 0 || s.totals.missingFx.length > 0) && (
          <Warn>
            {s.totals.missingQuotes.length > 0 && `Sin cotización (valuados al costo): ${s.totals.missingQuotes.join(', ')}. `}
            {s.totals.missingFx.length > 0 && `Sin tipo de cambio (excluidos de los totales): ${s.totals.missingFx.join(', ')}.`}
          </Warn>
        )}
        <SimpleGrid cols={{ base: 2, md: 4, xl: 7 }}>
          <KpiCard label="Valor total" value={fmtMoney(s.totals.totalValue, rc)} />
          <KpiCard label="Posiciones" value={fmtMoney(s.totals.positionsValue, rc)} />
          <KpiCard label="Cash" value={fmtMoney(s.totals.cash, rc)} />
          <KpiCard label="Invertido" value={fmtMoney(s.totals.invested, rc)} />
          <KpiCard label="G/P no realizada" value={<Pnl value={s.totals.unrealizedPnl} currency={rc} />} />
          <KpiCard label="Ingresos del mes" value={fmtMoney(s.income.month.net, rc)} sub={`Div. ${fmtMoney(s.income.month.dividends, rc)} · Primas ${fmtMoney(s.income.month.premiums, rc)}`} />
          <KpiCard label="Ingresos del año" value={fmtMoney(s.income.ytd.net, rc)} sub={`Acumulado histórico: ${fmtMoney(s.income.cumulative.net, rc)}`} />
        </SimpleGrid>
        <Tabs defaultValue="positions">
          <Tabs.List>
            <Tabs.Tab value="positions">Posiciones ({s.positions.length})</Tabs.Tab>
            <Tabs.Tab value="cash">Cash por cuenta</Tabs.Tab>
            <Tabs.Tab value="alloc">Distribución</Tabs.Tab>
            <Tabs.Tab value="income">Ingresos</Tabs.Tab>
            <Tabs.Tab value="audit">Tipos de cambio y correcciones</Tabs.Tab>
          </Tabs.List>
          <Tabs.Panel value="positions" pt="md">
            <DataTable
              rows={s.positions}
              rowKey={(p) => `${p.accountId}|${p.ticker}`}
              initialSort={{ key: 'mv', dir: 'desc' }}
              columns={[
                { key: 't', header: 'Ticker', render: (p) => <b>{p.ticker}</b>, sort: (p) => p.ticker },
                { key: 'n', header: 'Empresa', render: (p) => p.name },
                { key: 'a', header: 'Cuenta', render: (p) => accName(p.accountId), sort: (p) => accName(p.accountId) },
                { key: 'q', header: 'Cantidad', align: 'right', render: (p) => fmtQty(p.quantity), sort: (p) => p.quantity },
                { key: 'avg', header: 'Precio medio', align: 'right', render: (p) => fmtPrice(p.avgCost, p.currency) },
                { key: 'px', header: 'Cotización usada', align: 'right', render: (p) => fmtPrice(p.price, p.currency) },
                { key: 'asof', header: 'Fecha cotización', render: (p) => <Text size="xs" c="dimmed">{fmtDateTime(p.priceAsOf)} · {p.priceSource ?? '—'}</Text> },
                { key: 'mv', header: 'Valor de mercado', align: 'right', render: (p) => fmtMoney(p.marketValue, p.currency), sort: (p) => p.marketValueReporting },
                { key: 'mvr', header: `Valor ${rc}`, align: 'right', render: (p) => fmtMoney(p.marketValueReporting, rc), sort: (p) => p.marketValueReporting },
              ]}
            />
          </Tabs.Panel>
          <Tabs.Panel value="cash" pt="md">
            <DataTable
              rows={s.accounts}
              rowKey={(a) => a.accountId}
              columns={[
                { key: 'b', header: 'Broker', render: (a) => a.brokerName },
                { key: 'a', header: 'Cuenta', render: (a) => a.accountName },
                { key: 'c', header: 'Cash (moneda original)', align: 'right', render: (a) => fmtMulti(a.cash) },
                { key: 'r', header: `Cash ${rc}`, align: 'right', render: (a) => fmtMoney(a.cashReporting, rc), sort: (a) => a.cashReporting },
              ]}
            />
          </Tabs.Panel>
          <Tabs.Panel value="alloc" pt="md">
            <Grid>
              <Grid.Col span={{ base: 12, md: 6 }}>
                <SectionCard title="Por empresa">
                  <AllocationBars slices={s.allocation.byTicker} currency={rc} />
                </SectionCard>
              </Grid.Col>
              <Grid.Col span={{ base: 12, md: 6 }}>
                <SectionCard title="Por cuenta">
                  <AllocationBars slices={s.allocation.byAccount} currency={rc} />
                </SectionCard>
              </Grid.Col>
            </Grid>
          </Tabs.Panel>
          <Tabs.Panel value="income" pt="md">
            <Table fz="sm" striped style={{ fontVariantNumeric: 'tabular-nums' }}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th />
                  <Table.Th ta="right">Dividendos</Table.Th>
                  <Table.Th ta="right">Primas</Table.Th>
                  <Table.Th ta="right">Recompras/comisiones</Table.Th>
                  <Table.Th ta="right">Neto</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {(
                  [
                    ['Mes', s.income.month],
                    ['Año hasta la fecha', s.income.ytd],
                    ['Acumulado', s.income.cumulative],
                  ] as const
                ).map(([l, t]) => (
                  <Table.Tr key={l}>
                    <Table.Td>{l}</Table.Td>
                    <Table.Td ta="right">{fmtMoney(t.dividends, rc)}</Table.Td>
                    <Table.Td ta="right">{fmtMoney(t.premiums, rc)}</Table.Td>
                    <Table.Td ta="right">{fmtMoney(t.buybacks, rc)}</Table.Td>
                    <Table.Td ta="right" fw={600}>{fmtMoney(t.net, rc)}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
            {Object.keys(s.income.monthByCurrency).length > 0 && (
              <Text size="xs" c="dimmed" mt="xs">
                Ingresos del mes en moneda original: {Object.entries(s.income.monthByCurrency).map(([c, t]) => fmtMoney(t.net, c)).join(' · ')}
              </Text>
            )}
          </Tabs.Panel>
          <Tabs.Panel value="audit" pt="md">
            <Text size="sm" fw={600} mb={4}>
              Tipos de cambio usados (1 {rc} = x)
            </Text>
            {Object.keys(s.fxRates).length === 0 ? (
              <Text size="sm" c="dimmed">Ninguno (todo en {rc})</Text>
            ) : (
              Object.entries(s.fxRates).map(([c, r]) => (
                <Text key={c} size="sm">
                  {c}: {r.rate} ({r.source}, {fmtDate(r.date)})
                </Text>
              ))
            )}
            <Text size="sm" fw={600} mt="md" mb="xs">
              Registro de correcciones
            </Text>
            {s.corrections.length === 0 ? (
              <Text size="sm" c="dimmed">Sin correcciones</Text>
            ) : (
              <Timeline bulletSize={14} lineWidth={2}>
                {s.corrections.map((c) => (
                  <Timeline.Item key={c.at} title={`${fmtDateTime(c.at)} · ${c.reason}`}>
                    <Text size="xs" c="dimmed">{c.description}</Text>
                  </Timeline.Item>
                ))}
              </Timeline>
            )}
          </Tabs.Panel>
        </Tabs>
        <Group justify="space-between">
          <Button
            variant="subtle"
            color="red"
            onClick={() => confirmDelete(`el snapshot de ${periodLabel(s.id)}`, async () => { await deleteSnapshot(s.id); onClose(); }, <Text size="sm" c="red">Se pierde la fotografía histórica (precios y tipos de cambio usados). Si es un mes pasado solo podrá reconstruirse con precios actuales.</Text>)}
          >
            Eliminar snapshot
          </Button>
          <Group>
            {s.status === 'CLOSED' && (
              <Button variant="default" leftSection={<IconTool size={16} />} onClick={onCorrect}>
                Corregir
              </Button>
            )}
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}

export function HistoryPage() {
  const data = useData();
  const [detail, setDetail] = useState<PeriodKey | null>(null);
  const [correct, setCorrect] = useState<PeriodKey | null>(null);
  const [first, setFirst] = useState<PeriodKey | null>(null);
  const cur = currentPeriod();
  const rc = data.settings.reportingCurrency;
  useEffect(() => {
    void firstLedgerPeriod().then(setFirst);
  }, [data.ledger]);

  const snaps = data.snapshots;
  const byId = new Map(snaps.map((s) => [s.id, s]));
  const missing = useMemo(() => (first && first < cur ? periodRange(first, prevPeriod(cur)).filter((p) => !byId.has(p)) : []), [first, cur, snaps]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = [...snaps].reverse().map((s) => {
    const prev = byId.get(prevPeriod(s.id));
    const delta = prev && prev.reportingCurrency === s.reportingCurrency ? toNum(D(s.totals.totalValue).minus(prev.totals.totalValue)) : null;
    const deltaPct = delta !== null && prev!.totals.totalValue ? toNum(D(delta).div(prev!.totals.totalValue).times(100), 4) : null;
    return { s, delta, deltaPct };
  });
  const otherCurrency = snaps.some((s) => s.reportingCurrency !== rc);
  const chart = snaps.filter((s) => s.reportingCurrency === rc).map((s) => ({ label: periodShortLabel(s.id), value: s.totals.totalValue }));

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      notifyOk(ok);
    } catch (e) {
      notifyError(e);
    }
  };

  const detailSnap = detail ? byId.get(detail) : undefined;
  const correctSnap = correct ? byId.get(correct) : undefined;

  return (
    <>
      <PageHeader
        title="Histórico mensual"
        description="Un snapshot por mes con la composición completa del portfolio. El del mes en curso se actualiza solo; al empezar un mes nuevo, el anterior se cierra y queda inmutable."
        actions={
          <>
            <Button variant="default" leftSection={<IconCamera size={16} />} disabled={!data.accounts.length} onClick={() => run(saveCurrentSnapshotNow, 'Snapshot del mes actualizado')}>
              Actualizar snapshot de {periodLabel(cur)}
            </Button>
            <Button
              leftSection={<IconLock size={16} />}
              disabled={!data.accounts.length || byId.get(cur)?.status === 'CLOSED'}
              onClick={() =>
                modals.openConfirmModal({
                  title: `Cerrar ${periodLabel(cur)}`,
                  children: <Text size="sm">Se generará el snapshot de cierre con las cotizaciones actuales y quedará inmutable. Los movimientos posteriores de este mes no lo modificarán (salvo corrección explícita). ¿Continuar?</Text>,
                  labels: { confirm: 'Cerrar mes', cancel: 'Cancelar' },
                  onConfirm: () => run(() => closeSnapshotNow(cur), 'Mes cerrado'),
                })
              }
            >
              Cerrar mes manualmente
            </Button>
          </>
        }
      />
      {missing.length > 0 && (
        <Warn title="Meses sin snapshot">
          <Stack gap={6}>
            <Text size="sm">La aplicación no estuvo abierta durante estos meses. Podés reconstruirlos: la composición se calcula exactamente desde las operaciones, pero los precios serán los actuales (no históricos) y podrás corregirlos.</Text>
            <Group gap={6}>
              {missing.map((p) => (
                <Button key={p} size="compact-xs" variant="light" color="yellow" onClick={() => run(() => reconstructSnapshot(p), `${periodLabel(p)} reconstruido`)}>
                  {periodLabel(p)}
                </Button>
              ))}
            </Group>
          </Stack>
        </Warn>
      )}
      {otherCurrency && <Warn>Algunos snapshots se generaron con otra moneda de reporte; no se incluyen en el gráfico.</Warn>}
      <Stack>
      <SectionCard title="Evolución del valor total" description={`Cierre de cada mes, en ${rc}`}>
        <ValueLine data={chart} currency={rc} />
      </SectionCard>
      <SectionCard title="Snapshots">
        <ScrollArea>
          <DataTable
            rows={rows}
            rowKey={(r) => r.s.id}
            empty="Todavía no hay snapshots. Se crean automáticamente cuando hay cuentas registradas."
            columns={[
              { key: 'p', header: 'Período', render: (r) => <Button variant="subtle" size="compact-sm" onClick={() => setDetail(r.s.id)}>{periodLabel(r.s.id)}</Button>, sort: (r) => r.s.id },
              { key: 'st', header: 'Estado', render: (r) => <Badge size="sm" variant="light" color={r.s.status === 'CLOSED' ? 'gray' : 'blue'}>{r.s.status === 'CLOSED' ? 'Cerrado' : 'Abierto'}</Badge> },
              { key: 'src', header: 'Origen', render: (r) => <Text size="xs" c="dimmed">{SOURCE_LABEL[r.s.source]}{r.s.corrections.length ? ` · ${r.s.corrections.length} corr.` : ''}</Text> },
              { key: 'tv', header: 'Valor total', align: 'right', render: (r) => <b>{fmtMoney(r.s.totals.totalValue, r.s.reportingCurrency)}</b>, sort: (r) => r.s.totals.totalValue },
              { key: 'var', header: 'Variación', align: 'right', render: (r) => (r.delta === null ? '—' : <><Pnl value={r.delta} currency={r.s.reportingCurrency} /> <Text span size="xs" c="dimmed">({fmtPct(r.deltaPct, { sign: true })})</Text></>) },
              { key: 'pv', header: 'Posiciones', align: 'right', render: (r) => fmtMoney(r.s.totals.positionsValue, r.s.reportingCurrency) },
              { key: 'cash', header: 'Cash', align: 'right', render: (r) => fmtMoney(r.s.totals.cash, r.s.reportingCurrency) },
              { key: 'inv', header: 'Invertido', align: 'right', render: (r) => fmtMoney(r.s.totals.invested, r.s.reportingCurrency) },
              { key: 'unr', header: 'G/P no realiz.', align: 'right', render: (r) => <Pnl value={r.s.totals.unrealizedPnl} currency={r.s.reportingCurrency} /> },
              { key: 'inc', header: 'Ingresos mes', align: 'right', render: (r) => fmtMoney(r.s.income.month.net, r.s.reportingCurrency) },
              { key: 'gen', header: 'Actualizado', render: (r) => <Text size="xs" c="dimmed">{fmtDateTime(r.s.closedAt ?? r.s.generatedAt)}</Text> },
            ]}
          />
        </ScrollArea>
      </SectionCard>
      </Stack>
      {detailSnap && <SnapshotDetail snapshot={detailSnap} onClose={() => setDetail(null)} onCorrect={() => setCorrect(detailSnap.id)} />}
      {correctSnap && <CorrectionModal snapshot={correctSnap} onClose={() => setCorrect(null)} />}
    </>
  );
}
