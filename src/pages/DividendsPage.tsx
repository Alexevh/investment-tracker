import { useEffect, useMemo, useState } from 'react';
import { ActionIcon, Badge, Button, Grid, Group, Modal, NumberInput, SegmentedControl, Select, SimpleGrid, Stack, Text, TextInput, Textarea } from '@mantine/core';
import { DateInput } from '@mantine/dates';
import { IconEdit, IconPlus, IconTrash } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useData } from '../app/DataContext';
import { useAccountFilter } from '../hooks/useAppData';
import { closedSnapshotFor, computeDividendAmounts, deleteDividend, findDuplicateDividend, saveDividend, sharesAvailable, withholdingFromPct } from '../db/repositories';
import { useUiStore } from '../store/uiStore';
import { filterIncome, incomeItems, totalsByCurrency, totalsInReporting } from '../domain/income';
import { currentPeriod, periodEnd, periodRange, periodShortLabel, periodStart, prevPeriod, todayISO } from '../domain/dates';
import type { Dividend } from '../domain/types';
import { AccountSelect, CurrencyInput, KpiCard, PageHeader, SectionCard, TickerInput, Warn, confirmDelete, notifyError, notifyOk } from '../ui/components';
import { DataTable } from '../ui/DataTable';
import { StackedBars } from '../ui/charts';
import { fmtDate, fmtMoney, fmtMulti, fmtPrice, fmtQty } from '../ui/format';

const toDate = (s?: string) => (s ? dayjs(s).toDate() : null);
const fromDate = (d: Date | string | null) => (d ? dayjs(d).format('YYYY-MM-DD') : '');

function DividendModal({ draft, onClose }: { draft: Partial<Dividend>; onClose: () => void }) {
  const data = useData();
  const [f, setF] = useState({
    accountId: draft.accountId ?? data.accounts[0]?.id ?? '',
    ticker: draft.ticker ?? '',
    payDate: draft.payDate ?? todayISO(),
    exDate: draft.exDate ?? '',
    shares: (draft.shares ?? '') as number | string,
    amountPerShare: (draft.amountPerShare ?? '') as number | string,
    withholdingTax: (draft.withholdingTax ?? 0) as number | string,
    netOverride: (draft.id && draft.netAmount !== undefined ? draft.netAmount : '') as number | string,
    currency: draft.currency ?? 'USD',
    notes: draft.notes ?? '',
    affectsCash: draft.affectsCash ?? false,
  });
  const set = (p: Partial<typeof f>) => setF((s) => ({ ...s, ...p }));
  const [dup, setDup] = useState<Dividend | undefined>();
  const [closedWarn, setClosedWarn] = useState(false);
  const whPref = useUiStore((s) => s.withholding) ?? { mode: 'amount' as const, pct: 30 };
  const setWhPref = useUiStore((s) => s.setWithholding);
  const [whMode, setWhMode] = useState<'amount' | 'pct'>(whPref.mode);
  const [whPct, setWhPct] = useState<number | string>(() => {
    // Al editar en modo %, se muestra el porcentaje equivalente a la retención guardada.
    if (draft.id && draft.grossAmount && draft.withholdingTax !== undefined) return Math.round((draft.withholdingTax / draft.grossAmount) * 100 * 10000) / 10000;
    return whPref.pct;
  });
  const hasGross = f.shares !== '' && f.amountPerShare !== '' && Number(f.shares) > 0 && Number(f.amountPerShare) > 0;
  // Retención efectiva: el importe escrito o el % aplicado sobre el bruto.
  const withholding = whMode === 'pct' ? (hasGross && whPct !== '' ? withholdingFromPct(Number(f.shares), Number(f.amountPerShare), Number(whPct)) : 0) : Number(f.withholdingTax || 0);

  // Sugiere la cantidad de acciones en cartera a la fecha ex-dividendo (o de pago).
  useEffect(() => {
    if (draft.id || !f.accountId || !f.ticker) return;
    void sharesAvailable(f.accountId, f.ticker, f.exDate || f.payDate).then((q) => q > 0 && set({ shares: q }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.accountId, f.ticker, f.exDate, f.payDate]);
  useEffect(() => {
    void findDuplicateDividend({ id: draft.id, accountId: f.accountId, ticker: f.ticker, payDate: f.payDate }).then(setDup);
    void closedSnapshotFor(f.payDate).then((s) => setClosedWarn(!!s));
  }, [draft.id, f.accountId, f.ticker, f.payDate]);

  const amounts =
    f.shares !== '' && f.amountPerShare !== ''
      ? computeDividendAmounts({ shares: Number(f.shares), amountPerShare: Number(f.amountPerShare), withholdingTax: withholding, netAmount: f.netOverride === '' ? undefined : Number(f.netOverride) })
      : null;

  const submit = async () => {
    try {
      if (whMode === 'pct' && (whPct === '' || Number(whPct) < 0 || Number(whPct) > 100)) throw new Error('El porcentaje de retención debe estar entre 0 y 100');
      await saveDividend({
        id: draft.id,
        createdAt: draft.createdAt,
        accountId: f.accountId,
        ticker: f.ticker,
        payDate: f.payDate,
        exDate: f.exDate || undefined,
        shares: Number(f.shares),
        amountPerShare: Number(f.amountPerShare),
        withholdingTax: withholding,
        netAmount: f.netOverride === '' ? undefined : Number(f.netOverride),
        currency: f.currency,
        notes: f.notes || undefined,
        affectsCash: f.affectsCash,
      });
      setWhPref({ mode: whMode, pct: whMode === 'pct' ? Number(whPct) : whPref.pct });
      notifyOk(f.affectsCash ? 'Dividendo registrado y sumado al efectivo de la cuenta' : 'Dividendo registrado (no suma al efectivo)');
      onClose();
    } catch (e) {
      notifyError(e);
    }
  };

  return (
    <Modal opened onClose={onClose} title={draft.id ? 'Editar dividendo' : 'Registrar dividendo'} size="lg">
      <Stack>
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <AccountSelect accounts={data.accounts} brokers={data.brokers} required value={f.accountId} onChange={(v) => set({ accountId: v ?? '' })} />
          <TickerInput required instruments={data.instruments} value={f.ticker} onChange={(v) => set({ ticker: v })} onPick={(i) => set({ currency: i.currency })} />
          <DateInput label="Fecha de pago" required valueFormat="DD/MM/YYYY" value={toDate(f.payDate)} onChange={(d) => set({ payDate: fromDate(d) })} />
          <DateInput label="Fecha ex-dividendo" clearable valueFormat="DD/MM/YYYY" value={toDate(f.exDate)} onChange={(d) => set({ exDate: fromDate(d) })} />
          <NumberInput label="Acciones que generan el dividendo" required min={0} decimalScale={6} decimalSeparator="," thousandSeparator="." value={f.shares} onChange={(v) => set({ shares: v })} />
          <NumberInput label="Dividendo por acción" required min={0} decimalScale={6} decimalSeparator="," value={f.amountPerShare} onChange={(v) => set({ amountPerShare: v })} />
          <Stack gap={4}>
            <Group justify="space-between" gap="xs" wrap="nowrap">
              <Text size="sm" fw={500}>
                Retención de impuestos
              </Text>
              <SegmentedControl
                size="xs"
                value={whMode}
                onChange={(v) => {
                  const mode = v as 'amount' | 'pct';
                  // Al cambiar de modo se conserva la retención equivalente.
                  if (mode === 'amount') set({ withholdingTax: withholding });
                  else if (hasGross && Number(f.withholdingTax) > 0) setWhPct(Math.round((Number(f.withholdingTax) / (Number(f.shares) * Number(f.amountPerShare))) * 100 * 10000) / 10000);
                  setWhMode(mode);
                }}
                data={[
                  { value: 'amount', label: 'Importe' },
                  { value: 'pct', label: '%' },
                ]}
                aria-label="Tipo de retención"
              />
            </Group>
            {whMode === 'amount' ? (
              <NumberInput min={0} decimalScale={4} decimalSeparator="," thousandSeparator="." value={f.withholdingTax} onChange={(v) => set({ withholdingTax: v })} aria-label="Retención (importe)" />
            ) : (
              <NumberInput
                min={0}
                max={100}
                decimalScale={4}
                decimalSeparator=","
                suffix=" %"
                value={whPct}
                onChange={setWhPct}
                aria-label="Retención (%)"
                description={hasGross ? `= ${fmtMoney(withholding, f.currency || 'USD')} sobre ${fmtMoney(Number(f.shares) * Number(f.amountPerShare), f.currency || 'USD')} bruto` : 'Completá acciones y dividendo por acción para calcular el importe'}
              />
            )}
          </Stack>
          <CurrencyInput required value={f.currency} onChange={(v) => set({ currency: v })} />
          <NumberInput
            label="Importe neto recibido"
            description={amounts ? `Calculado: ${fmtMoney(amounts.grossAmount, f.currency || 'USD')} bruto − retención. Completalo solo si el broker informa otro importe.` : undefined}
            placeholder={amounts ? String(amounts.netAmount) : undefined}
            min={0}
            decimalScale={4}
            decimalSeparator=","
            value={f.netOverride}
            onChange={(v) => set({ netOverride: v })}
          />
        </SimpleGrid>
        <Stack gap={4}>
          <Text size="sm" fw={500}>Efectivo de la cuenta</Text>
          <SegmentedControl
            value={f.affectsCash ? 'cash' : 'ignore'}
            onChange={(v) => set({ affectsCash: v === 'cash' })}
            data={[
              { value: 'ignore', label: 'Ignorar (reinvertido)' },
              { value: 'cash', label: 'Sumar a la caja' },
            ]}
            aria-label="Efectivo de la cuenta"
          />
          <Text size="xs" c="dimmed">
            {f.affectsCash
              ? 'El importe neto se suma al cash disponible de la cuenta.'
              : 'Cuenta como ingreso, pero no modifica el cash. Si se reinvirtió en acciones, registrá la compra marcada para no afectar el efectivo.'}
          </Text>
        </Stack>
        <Textarea label="Observaciones" value={f.notes} onChange={(e) => set({ notes: e.currentTarget.value })} />
        {dup && <Warn title="Posible duplicado">Ya existe un dividendo de {dup.ticker} en esta cuenta con fecha de pago {fmtDate(dup.payDate)} ({fmtMoney(dup.netAmount, dup.currency)}). Verificá antes de guardar para no contarlo dos veces.</Warn>}
        {closedWarn && <Warn>La fecha de pago pertenece a un mes con snapshot cerrado: ese snapshot no se modificará automáticamente.</Warn>}
        <Group justify="space-between">
          <Text size="sm">{amounts && <>Bruto {fmtMoney(amounts.grossAmount, f.currency || 'USD')} · Neto <b>{fmtMoney(amounts.netAmount, f.currency || 'USD')}</b></>}</Text>
          <Button onClick={submit}>Guardar</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

export function DividendsPage() {
  const data = useData();
  const filter = useAccountFilter(data);
  const rc = data.settings.reportingCurrency;
  const [draft, setDraft] = useState<Partial<Dividend> | null>(null);
  const [ticker, setTicker] = useState('');
  const [year, setYear] = useState<string | null>(null);

  const dividends = useMemo(
    () => data.ledger.dividends.filter((d) => (!filter || filter.has(d.accountId)) && (!ticker || d.ticker.includes(ticker.toUpperCase())) && (!year || d.payDate.startsWith(year))),
    [data.ledger.dividends, filter, ticker, year],
  );
  const years = [...new Set(data.ledger.dividends.map((d) => d.payDate.slice(0, 4)))].sort().reverse();
  const accName = (id: string) => {
    const a = data.accounts.find((x) => x.id === id);
    return a ? `${data.brokers.find((b) => b.id === a.brokerId)?.name ?? ''} · ${a.name}` : '—';
  };

  const s = useMemo(() => {
    const items = incomeItems({ dividends, options: [] });
    const cur = currentPeriod();
    const y = cur.slice(0, 4);
    const month = totalsInReporting(filterIncome(items, { from: periodStart(cur), to: periodEnd(cur) }), data.fx);
    const ytd = totalsInReporting(filterIncome(items, { from: `${y}-01-01`, to: `${y}-12-31` }), data.fx);
    const all = totalsInReporting(items, data.fx);
    let from = cur;
    for (let i = 0; i < 23; i++) from = prevPeriod(from);
    const monthly = periodRange(from, cur).map((p) => ({ label: periodShortLabel(p), dividends: totalsInReporting(filterIncome(items, { from: periodStart(p), to: periodEnd(p) }), data.fx).totals.dividends }));
    const yearly = [...new Set(items.map((i) => i.year))].sort().map((yr) => ({ label: String(yr), dividends: totalsInReporting(filterIncome(items, { from: `${yr}-01-01`, to: `${yr}-12-31` }), data.fx).totals.dividends }));
    const group = (key: (d: Dividend) => string) => {
      const m = new Map<string, Dividend[]>();
      for (const d of dividends) m.set(key(d), [...(m.get(key(d)) ?? []), d]);
      return [...m.entries()].map(([k, list]) => {
        const li = incomeItems({ dividends: list, options: [] });
        return { key: k, count: list.length, byCurrency: Object.fromEntries(Object.entries(totalsByCurrency(li)).map(([c, t]) => [c, t.dividends])), reporting: totalsInReporting(li, data.fx).totals.dividends, last: list.map((d) => d.payDate).sort().at(-1)! };
      });
    };
    return { month: month.totals.dividends, ytd: ytd.totals.dividends, all: all.totals.dividends, monthly, yearly, byTicker: group((d) => d.ticker), byAccount: group((d) => d.accountId), missingFx: all.missingFx };
  }, [dividends, data.fx]);

  return (
    <>
      <PageHeader
        title="Dividendos"
        description="Los dividendos siempre cuentan como ingreso. Al registrarlos elegís si el neto se suma a la caja de la cuenta o se ignora (por ejemplo, si se reinvirtió automáticamente)."
        actions={
          <>
            <TextInput placeholder="Filtrar ticker" value={ticker} onChange={(e) => setTicker(e.currentTarget.value)} w={140} />
            <Select placeholder="Todos los años" clearable data={years} value={year} onChange={setYear} w={150} />
            <Button leftSection={<IconPlus size={16} />} disabled={!data.accounts.length} onClick={() => setDraft({})}>
              Registrar dividendo
            </Button>
          </>
        }
      />
      {s.missingFx.length > 0 && <Warn>Totales en {rc} excluyen importes en {s.missingFx.join(', ')} por falta de tipo de cambio.</Warn>}
      <SimpleGrid cols={{ base: 2, md: 4 }} mb="md">
        <KpiCard label="Recibido este mes" value={fmtMoney(s.month, rc)} />
        <KpiCard label={`Recibido en ${currentPeriod().slice(0, 4)}`} value={fmtMoney(s.ytd, rc)} />
        <KpiCard label={year ? `Total ${year}` : 'Total histórico'} value={fmtMoney(s.all, rc)} />
        <KpiCard label="Pagos registrados" value={dividends.length} />
      </SimpleGrid>
      <Grid mb="md">
        <Grid.Col span={{ base: 12, lg: 8 }}>
          <SectionCard title="Dividendos por mes" description={`Últimos 24 meses, netos, en ${rc}`}>
            <StackedBars data={s.monthly} series={[{ key: 'dividends', label: 'Dividendos' }]} currency={rc} />
          </SectionCard>
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 4 }}>
          <SectionCard title="Dividendos por año" description={`Netos, en ${rc}`}>
            <StackedBars data={s.yearly} series={[{ key: 'dividends', label: 'Dividendos' }]} currency={rc} />
          </SectionCard>
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 6 }}>
          <SectionCard title="Por empresa">
            <DataTable
              rows={s.byTicker}
              rowKey={(r) => r.key}
              initialSort={{ key: 'rep', dir: 'desc' }}
              maxHeight={320}
              columns={[
                { key: 'k', header: 'Ticker', render: (r) => <b>{r.key}</b>, sort: (r) => r.key },
                { key: 'n', header: 'Pagos', align: 'right', render: (r) => r.count, sort: (r) => r.count },
                { key: 'orig', header: 'Moneda original', align: 'right', render: (r) => fmtMulti(r.byCurrency) },
                { key: 'rep', header: rc, align: 'right', render: (r) => fmtMoney(r.reporting, rc), sort: (r) => r.reporting },
              ]}
            />
          </SectionCard>
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 6 }}>
          <SectionCard title="Por cuenta">
            <DataTable
              rows={s.byAccount}
              rowKey={(r) => r.key}
              initialSort={{ key: 'rep', dir: 'desc' }}
              columns={[
                { key: 'k', header: 'Cuenta', render: (r) => accName(r.key) },
                { key: 'n', header: 'Pagos', align: 'right', render: (r) => r.count, sort: (r) => r.count },
                { key: 'orig', header: 'Moneda original', align: 'right', render: (r) => fmtMulti(r.byCurrency) },
                { key: 'rep', header: rc, align: 'right', render: (r) => fmtMoney(r.reporting, rc), sort: (r) => r.reporting },
              ]}
            />
          </SectionCard>
        </Grid.Col>
      </Grid>
      <SectionCard title="Historial de pagos">
        <DataTable
          rows={dividends}
          rowKey={(d) => d.id}
          initialSort={{ key: 'pay', dir: 'desc' }}
          empty="Sin dividendos registrados"
          columns={[
            { key: 'pay', header: 'Pago', render: (d) => fmtDate(d.payDate), sort: (d) => d.payDate },
            { key: 'ex', header: 'Ex-div.', render: (d) => fmtDate(d.exDate) },
            { key: 't', header: 'Ticker', render: (d) => <b>{d.ticker}</b>, sort: (d) => d.ticker },
            { key: 'acc', header: 'Cuenta', render: (d) => <Text size="sm" c="dimmed">{accName(d.accountId)}</Text> },
            { key: 'sh', header: 'Acciones', align: 'right', render: (d) => fmtQty(d.shares) },
            { key: 'dps', header: 'Div./acción', align: 'right', render: (d) => fmtPrice(d.amountPerShare) },
            { key: 'g', header: 'Bruto', align: 'right', render: (d) => fmtMoney(d.grossAmount, d.currency) },
            { key: 'w', header: 'Retención', align: 'right', render: (d) => fmtMoney(d.withholdingTax, d.currency) },
            { key: 'net', header: 'Neto recibido', align: 'right', render: (d) => <b>{fmtMoney(d.netAmount, d.currency)}</b>, sort: (d) => d.netAmount },
            {
              key: 'cash',
              header: 'Caja',
              render: (d) =>
                d.affectsCash ? (
                  <Badge size="xs" variant="light" color="teal">sumado</Badge>
                ) : (
                  <Badge size="xs" variant="outline" color="gray">ignorado</Badge>
                ),
              sort: (d) => (d.affectsCash ? 1 : 0),
            },
            { key: 'notes', header: 'Obs.', render: (d) => <Text size="xs" c="dimmed" maw={160} truncate>{d.notes}</Text> },
            {
              key: 'act',
              header: '',
              render: (d) => (
                <Group gap={2} wrap="nowrap">
                  <ActionIcon size="sm" variant="subtle" color="gray" onClick={() => setDraft(d)} aria-label="Editar">
                    <IconEdit size={14} />
                  </ActionIcon>
                  <ActionIcon size="sm" variant="subtle" color="red" onClick={() => confirmDelete(`el dividendo de ${d.ticker} del ${fmtDate(d.payDate)}`, () => deleteDividend(d.id))} aria-label="Eliminar">
                    <IconTrash size={14} />
                  </ActionIcon>
                </Group>
              ),
            },
          ]}
        />
      </SectionCard>
      {draft && <DividendModal draft={draft} onClose={() => setDraft(null)} />}
    </>
  );
}
