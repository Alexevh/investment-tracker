import { useEffect, useMemo, useState } from 'react';
import { ActionIcon, Alert, Badge, Button, Divider, Group, Menu, Modal, NumberInput, Paper, SegmentedControl, Select, SimpleGrid, Stack, Tabs, Text, Textarea, Tooltip } from '@mantine/core';
import { DateInput } from '@mantine/dates';
import { IconDots, IconPlus } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useData } from '../app/DataContext';
import { useAccountFilter } from '../hooks/useAppData';
import { averageCost, closedSnapshotFor, deleteOption, saveOption, sharesAvailable, type OptionInput } from '../db/repositories';
import { STATUS_LABEL, STRATEGY_LABEL, optionMetrics, optionShares, strikeDistance, type MoneynessState } from '../domain/options';
import { filterIncome, incomeItems, totalsInReporting } from '../domain/income';
import { toReporting } from '../domain/fx';
import { D, toNum, sum } from '../domain/money';
import { currentPeriod, periodEnd, periodRange, periodShortLabel, periodStart, prevPeriod, todayISO } from '../domain/dates';
import type { CoveredCallReference, OptionStatus, OptionStrategy, OptionTrade } from '../domain/types';
import { AccountSelect, CurrencyInput, KpiCard, PageHeader, Pnl, SectionCard, TickerInput, Warn, confirmDelete, notifyError, notifyOk } from '../ui/components';
import { DataTable } from '../ui/DataTable';
import { StackedBars } from '../ui/charts';
import { fmtDate, fmtDateTime, fmtMoney, fmtNum, fmtPct, fmtPrice, fromNow } from '../ui/format';

const toDate = (s?: string) => (s ? dayjs(s).toDate() : null);
const fromDate = (d: Date | string | null) => (d ? dayjs(d).format('YYYY-MM-DD') : '');
const STATUS_COLOR: Record<OptionStatus, string> = { OPEN: 'blue', CLOSED: 'gray', EXPIRED: 'teal', ASSIGNED: 'orange' };
const REF_LABEL: Record<CoveredCallReference, string> = {
  UNDERLYING_AT_OPEN: 'Cotización del subyacente al abrir',
  AVG_COST: 'Precio medio de compra de las acciones',
  STRIKE: 'Strike',
  MANUAL: 'Precio manual',
};

type Draft = Partial<OptionTrade>;

function OptionModal({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const data = useData();
  const [f, setF] = useState({
    accountId: draft.accountId ?? data.accounts[0]?.id ?? '',
    underlying: draft.underlying ?? '',
    strategy: draft.strategy ?? ('CASH_SECURED_PUT' as OptionStrategy),
    strike: (draft.strike ?? '') as number | string,
    openDate: draft.openDate ?? todayISO(),
    expirationDate: draft.expirationDate ?? '',
    contracts: (draft.contracts ?? 1) as number | string,
    multiplier: (draft.multiplier ?? 100) as number | string,
    premiumPerShare: (draft.premiumPerShare ?? '') as number | string,
    openFees: (draft.openFees ?? 0) as number | string,
    currency: draft.currency ?? 'USD',
    referenceBasis: draft.referenceBasis ?? ('UNDERLYING_AT_OPEN' as CoveredCallReference),
    referencePrice: (draft.referencePrice ?? '') as number | string,
    status: draft.status ?? ('OPEN' as OptionStatus),
    closeDate: draft.closeDate ?? '',
    closePricePerShare: (draft.closePricePerShare ?? '') as number | string,
    closeFees: (draft.closeFees ?? 0) as number | string,
    notes: draft.notes ?? '',
  });
  const set = (p: Partial<typeof f>) => setF((s) => ({ ...s, ...p }));
  const [held, setHeld] = useState<number | null>(null);
  const [closedWarn, setClosedWarn] = useState(false);

  // Sugerencias para el precio de referencia de la Covered Call.
  useEffect(() => {
    if (f.strategy !== 'COVERED_CALL' || !f.underlying || draft.id) return;
    const t = f.underlying.toUpperCase();
    if (f.referenceBasis === 'UNDERLYING_AT_OPEN') {
      const q = data.quotes.get(t);
      if (q && f.referencePrice === '') set({ referencePrice: q.price });
    } else if (f.referenceBasis === 'AVG_COST') {
      void averageCost(f.accountId, t, f.openDate).then((c) => c !== null && set({ referencePrice: toNum(D(c), 4) }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.strategy, f.referenceBasis, f.underlying, f.accountId]);

  useEffect(() => {
    if (!f.accountId || !f.underlying) return setHeld(null);
    void sharesAvailable(f.accountId, f.underlying, f.openDate).then(setHeld);
  }, [f.accountId, f.underlying, f.openDate, data.ledger.trades]);
  useEffect(() => {
    void closedSnapshotFor(f.openDate).then((s) => setClosedWarn(!!s));
  }, [f.openDate]);

  const input = (): OptionInput => ({
    id: draft.id,
    accountId: f.accountId,
    underlying: f.underlying,
    strategy: f.strategy,
    strike: Number(f.strike),
    openDate: f.openDate,
    expirationDate: f.expirationDate,
    contracts: Number(f.contracts),
    multiplier: Number(f.multiplier),
    premiumPerShare: Number(f.premiumPerShare),
    openFees: Number(f.openFees || 0),
    currency: f.currency,
    referenceBasis: f.strategy === 'COVERED_CALL' ? f.referenceBasis : undefined,
    referencePrice: f.strategy === 'COVERED_CALL' && f.referencePrice !== '' ? Number(f.referencePrice) : undefined,
    status: f.status,
    closeDate: f.status === 'OPEN' ? undefined : f.closeDate || (f.status === 'EXPIRED' ? f.expirationDate : ''),
    closePricePerShare: f.status === 'CLOSED' && f.closePricePerShare !== '' ? Number(f.closePricePerShare) : undefined,
    closeFees: Number(f.closeFees || 0),
    notes: f.notes || undefined,
  });

  const preview = useMemo(() => {
    const i = input();
    if (!(i.strike > 0) || !i.expirationDate || !(i.contracts > 0) || !(i.premiumPerShare >= 0)) return null;
    return optionMetrics({ ...i, id: '', optionType: i.strategy === 'COVERED_CALL' ? 'CALL' : 'PUT', createdAt: '', updatedAt: '' } as OptionTrade);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f]);

  const shares = optionShares({ multiplier: Number(f.multiplier) || 0, contracts: Number(f.contracts) || 0 });
  const submit = async () => {
    try {
      await saveOption(input());
      notifyOk('Operación guardada');
      onClose();
    } catch (e) {
      notifyError(e);
    }
  };

  return (
    <Modal opened onClose={onClose} title={draft.id ? 'Editar operación con opciones' : 'Nueva operación con opciones'} size="xl">
      <Stack>
        <SegmentedControl
          data={[
            { value: 'CASH_SECURED_PUT', label: 'Cash Secured Put (venta de Put)' },
            { value: 'COVERED_CALL', label: 'Covered Call (venta de Call)' },
          ]}
          value={f.strategy}
          onChange={(v) => set({ strategy: v as OptionStrategy })}
        />
        <SimpleGrid cols={{ base: 1, sm: 3 }}>
          <AccountSelect accounts={data.accounts} brokers={data.brokers} required value={f.accountId} onChange={(v) => set({ accountId: v ?? '' })} />
          <TickerInput label="Subyacente" required instruments={data.instruments} value={f.underlying} onChange={(v) => set({ underlying: v })} onPick={(i) => set({ currency: i.currency })} />
          <Select label="Tipo de opción" data={['CALL', 'PUT']} value={f.strategy === 'COVERED_CALL' ? 'CALL' : 'PUT'} disabled />
          <NumberInput label="Strike" required min={0} decimalScale={4} decimalSeparator="," thousandSeparator="." value={f.strike} onChange={(v) => set({ strike: v })} />
          <NumberInput label="Contratos" required min={1} allowDecimal={false} value={f.contracts} onChange={(v) => set({ contracts: v })} />
          <NumberInput label="Multiplicador" required min={1} value={f.multiplier} onChange={(v) => set({ multiplier: v })} />
          <DateInput label="Fecha de apertura" required valueFormat="DD/MM/YYYY" value={toDate(f.openDate)} onChange={(d) => set({ openDate: fromDate(d) })} />
          <DateInput label="Fecha de vencimiento" required valueFormat="DD/MM/YYYY" value={toDate(f.expirationDate)} onChange={(d) => set({ expirationDate: fromDate(d) })} />
          <CurrencyInput required value={f.currency} onChange={(v) => set({ currency: v })} />
          <NumberInput label="Prima recibida por acción" required min={0} decimalScale={4} decimalSeparator="," thousandSeparator="." value={f.premiumPerShare} onChange={(v) => set({ premiumPerShare: v })} />
          <NumberInput label="Comisiones de apertura" min={0} decimalScale={4} decimalSeparator="," value={f.openFees} onChange={(v) => set({ openFees: v })} />
        </SimpleGrid>

        {f.strategy === 'COVERED_CALL' && (
          <SimpleGrid cols={{ base: 1, sm: 2 }}>
            <Select
              label="Capital comprometido según"
              data={(Object.keys(REF_LABEL) as CoveredCallReference[]).map((k) => ({ value: k, label: REF_LABEL[k] }))}
              value={f.referenceBasis}
              onChange={(v) => set({ referenceBasis: (v as CoveredCallReference) ?? 'UNDERLYING_AT_OPEN', referencePrice: '' })}
            />
            {f.referenceBasis !== 'STRIKE' && (
              <NumberInput label="Precio de referencia por acción" required min={0} decimalScale={4} decimalSeparator="," thousandSeparator="." value={f.referencePrice} onChange={(v) => set({ referencePrice: v })} description="Queda fijo para que el retorno no cambie con el mercado" />
            )}
          </SimpleGrid>
        )}
        {f.strategy === 'COVERED_CALL' && held !== null && held < shares && (
          <Warn>La cuenta tiene {fmtNum(held, 0, 6)} acciones de {f.underlying.toUpperCase()} a la fecha de apertura y la Covered Call cubre {shares}. No estaría totalmente cubierta.</Warn>
        )}

        <Divider label="Estado" labelPosition="left" />
        <SimpleGrid cols={{ base: 1, sm: 4 }}>
          <Select label="Estado" data={(Object.keys(STATUS_LABEL) as OptionStatus[]).map((s) => ({ value: s, label: STATUS_LABEL[s] }))} value={f.status} onChange={(v) => set({ status: (v as OptionStatus) ?? 'OPEN', closeDate: v === 'EXPIRED' ? f.expirationDate : f.closeDate })} />
          {f.status !== 'OPEN' && <DateInput label={f.status === 'ASSIGNED' ? 'Fecha de asignación' : f.status === 'EXPIRED' ? 'Fecha de expiración' : 'Fecha de cierre'} required valueFormat="DD/MM/YYYY" value={toDate(f.closeDate)} onChange={(d) => set({ closeDate: fromDate(d) })} />}
          {f.status === 'CLOSED' && <NumberInput label="Precio de recompra por acción" required min={0} decimalScale={4} decimalSeparator="," value={f.closePricePerShare} onChange={(v) => set({ closePricePerShare: v })} />}
          {f.status !== 'OPEN' && <NumberInput label="Comisiones de cierre" min={0} decimalScale={4} decimalSeparator="," value={f.closeFees} onChange={(v) => set({ closeFees: v })} />}
        </SimpleGrid>
        {f.status === 'ASSIGNED' && (
          <Alert color="orange" variant="light">
            Al guardar se registrará automáticamente una {f.strategy === 'CASH_SECURED_PUT' ? 'COMPRA' : 'VENTA'} de {shares} acciones de {f.underlying.toUpperCase() || '—'} a {f.strike || '—'} en la cuenta, con su impacto en el efectivo. Si luego cambiás el estado, esa operación se elimina.
          </Alert>
        )}
        <Textarea label="Observaciones" value={f.notes} onChange={(e) => set({ notes: e.currentTarget.value })} />
        {closedWarn && <Warn>La fecha de apertura pertenece a un mes con snapshot cerrado: ese snapshot no se modificará automáticamente.</Warn>}

        {preview && (
          <Paper withBorder p="sm" bg="var(--mantine-color-default-hover)">
            <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="xs">
              <Metric label="Prima total" value={fmtMoney(preview.premiumTotal, f.currency || 'USD')} />
              <Metric label="Capital comprometido" value={fmtMoney(preview.capital, f.currency || 'USD')} />
              <Metric label="Retorno" value={fmtPct(preview.returnPct, { dp: 3 })} />
              <Metric label="Anualizado" value={fmtPct(preview.annualizedPct)} />
              <Metric label="Retorno diario" value={fmtPct(preview.dailyPct, { dp: 4 })} />
              <Metric label="Días de la operación" value={String(preview.totalDays)} />
              <Metric label="Días restantes" value={preview.daysRemaining === null ? '—' : String(preview.daysRemaining)} />
              <Metric label="Break-even" value={fmtPrice(preview.breakeven, f.currency || 'USD')} />
              {preview.realizedPnl !== null && <Metric label="Resultado neto realizado" value={<Pnl value={preview.realizedPnl} currency={f.currency || 'USD'} />} />}
            </SimpleGrid>
          </Paper>
        )}
        <Group justify="flex-end">
          <Button onClick={submit}>Guardar</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

function Metric({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text fw={600} size="sm" style={{ fontVariantNumeric: 'tabular-nums' }}>
        {value}
      </Text>
    </div>
  );
}

/** Cierre rápido: expirar, asignar o recomprar una opción abierta. */
function ResolveModal({ option, status, onClose }: { option: OptionTrade; status: Exclude<OptionStatus, 'OPEN'>; onClose: () => void }) {
  const [closeDate, setCloseDate] = useState(status === 'EXPIRED' || status === 'ASSIGNED' ? option.expirationDate : todayISO());
  const [price, setPrice] = useState<number | string>('');
  const [fees, setFees] = useState<number | string>(0);
  const submit = async () => {
    try {
      const { id, createdAt: _c, updatedAt: _u, assignmentTradeId: _a, optionType: _o, ...rest } = option;
      await saveOption({ ...rest, id, status, closeDate, closePricePerShare: status === 'CLOSED' ? Number(price) : undefined, closeFees: Number(fees || 0) });
      notifyOk(`Opción marcada como ${STATUS_LABEL[status].toLowerCase()}`);
      onClose();
    } catch (e) {
      notifyError(e);
    }
  };
  return (
    <Modal opened onClose={onClose} title={`${STATUS_LABEL[status]}: ${option.underlying} ${option.optionType} ${option.strike}`}>
      <Stack>
        <DateInput label="Fecha" valueFormat="DD/MM/YYYY" value={toDate(closeDate)} onChange={(d) => setCloseDate(fromDate(d))} />
        {status === 'CLOSED' && <NumberInput label="Precio de recompra por acción" required min={0} decimalScale={4} decimalSeparator="," value={price} onChange={setPrice} />}
        <NumberInput label="Comisiones" min={0} decimalScale={4} decimalSeparator="," value={fees} onChange={setFees} />
        {status === 'ASSIGNED' && (
          <Text size="sm" c="dimmed">
            Se registrará una {option.strategy === 'CASH_SECURED_PUT' ? 'compra' : 'venta'} de {optionShares(option)} acciones a {option.strike} {option.currency}.
          </Text>
        )}
        <Group justify="flex-end">
          <Button onClick={submit}>Confirmar</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

const MONEYNESS_COLOR: Record<MoneynessState, string> = { OTM: 'teal', NEAR: 'orange', ITM: 'red' };
const MONEYNESS_HINT: Record<'CC' | 'CSP', Record<MoneynessState, (p: number) => string>> = {
  CC: {
    OTM: (p) => `El precio tendría que subir ${fmtNum(p, 1)} % para alcanzar el strike.`,
    NEAR: (p) => `Cerca del strike: una suba de ${fmtNum(p, 1)} % la deja ITM (riesgo de asignación).`,
    ITM: (p) => `El precio está ${fmtNum(p, 1)} % por encima del strike: riesgo de asignación (te venden las acciones).`,
  },
  CSP: {
    OTM: (p) => `El precio tendría que caer ${fmtNum(p, 1)} % para alcanzar el strike.`,
    NEAR: (p) => `Cerca del strike: una caída de ${fmtNum(p, 1)} % la deja ITM (riesgo de asignación).`,
    ITM: (p) => `El precio está ${fmtNum(p, 1)} % por debajo del strike: riesgo de asignación (comprás las acciones).`,
  },
};

export function OptionsPage() {
  const data = useData();
  const filter = useAccountFilter(data);
  const rc = data.settings.reportingCurrency;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [resolve, setResolve] = useState<{ option: OptionTrade; status: Exclude<OptionStatus, 'OPEN'> } | null>(null);
  const today = todayISO();

  const rows = useMemo(
    () =>
      data.ledger.options
        .filter((o) => !filter || filter.has(o.accountId))
        .map((o) => {
          const acc = data.accounts.find((a) => a.id === o.accountId);
          const q = data.quotes.get(o.underlying.toUpperCase());
          return { o, m: optionMetrics(o, today), q, dist: strikeDistance(o, q?.price), accName: acc ? `${data.brokers.find((b) => b.id === acc.brokerId)?.name ?? ''} · ${acc.name}` : '—' };
        }),
    [data, filter, today],
  );
  const open = rows.filter((r) => r.o.status === 'OPEN');
  const history = rows.filter((r) => r.o.status !== 'OPEN');

  const stats = useMemo(() => {
    const conv = (v: number | null, cur: string) => (v === null ? null : toReporting(v, cur, data.fx));
    const year = today.slice(0, 4);
    const items = filterIncome(incomeItems({ dividends: [], options: rows.map((r) => r.o) }), {});
    const ytd = totalsInReporting(filterIncome(items, { from: `${year}-01-01`, to: `${year}-12-31` }), data.fx);
    const all = totalsInReporting(items, data.fx);
    const openPremium = sum(open.map((r) => conv(r.m.premiumTotal, r.o.currency) ?? 0));
    const openCapital = sum(open.map((r) => conv(r.m.capital ?? 0, r.o.currency) ?? 0));
    const realized = sum(history.map((r) => conv(r.m.realizedPnl ?? 0, r.o.currency) ?? 0));
    const withReturn = rows.filter((r) => r.m.returnPct !== null);
    const avgReturn = withReturn.length ? toNum(D(sum(withReturn.map((r) => r.m.returnPct!))).div(withReturn.length), 4) : null;
    const avgAnnual = withReturn.length ? toNum(D(sum(withReturn.map((r) => r.m.annualizedPct!))).div(withReturn.length), 4) : null;
    // Ingresos por primas por mes (últimos 12 meses)
    let from = currentPeriod();
    for (let i = 0; i < 11; i++) from = prevPeriod(from);
    const monthly = periodRange(from, currentPeriod()).map((p) => {
      const t = totalsInReporting(filterIncome(items, { from: periodStart(p), to: periodEnd(p) }), data.fx).totals;
      return { label: periodShortLabel(p), premiums: t.premiums, costs: -t.buybacks, net: t.net };
    });
    return { ytd: ytd.totals, all: all.totals, openPremium, openCapital, realized, avgReturn, avgAnnual, monthly, missingFx: [...new Set([...ytd.missingFx, ...all.missingFx])] };
  }, [rows, open, history, data.fx, today]);

  const needsUpdate = open.filter((r) => r.m.needsUpdate);

  const actions = (r: (typeof rows)[number]) => (
    <Menu position="bottom-end" withinPortal>
      <Menu.Target>
        <ActionIcon size="sm" variant="subtle" color="gray" aria-label="Acciones">
          <IconDots size={14} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item onClick={() => setDraft(r.o)}>Editar</Menu.Item>
        {r.o.status === 'OPEN' && (
          <>
            <Menu.Item onClick={() => setResolve({ option: r.o, status: 'EXPIRED' })}>Marcar expirada</Menu.Item>
            <Menu.Item onClick={() => setResolve({ option: r.o, status: 'ASSIGNED' })}>Marcar asignada</Menu.Item>
            <Menu.Item onClick={() => setResolve({ option: r.o, status: 'CLOSED' })}>Cerrar (recompra)</Menu.Item>
          </>
        )}
        <Menu.Item onClick={() => setDraft({ ...r.o, id: undefined, status: 'OPEN', closeDate: undefined, closePricePerShare: undefined, openDate: todayISO(), expirationDate: '' })}>Duplicar (roll)</Menu.Item>
        <Menu.Divider />
        <Menu.Item color="red" onClick={() => confirmDelete(`la operación ${r.o.underlying} ${r.o.optionType} ${r.o.strike}`, () => deleteOption(r.o.id), r.o.assignmentTradeId ? <Text size="sm" c="orange">También se eliminará la operación de acciones generada por la asignación.</Text> : undefined)}>
          Eliminar
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );

  const baseCols = [
    { key: 'und', header: 'Subyacente', render: (r: (typeof rows)[number]) => <b>{r.o.underlying}</b>, sort: (r: (typeof rows)[number]) => r.o.underlying },
    { key: 'acc', header: 'Cuenta', render: (r: (typeof rows)[number]) => <Text size="sm" c="dimmed">{r.accName}</Text> },
    { key: 'strat', header: 'Estrategia', render: (r: (typeof rows)[number]) => <Tooltip label={STRATEGY_LABEL[r.o.strategy]}><Badge variant="light" size="sm" color={r.o.strategy === 'COVERED_CALL' ? 'violet' : 'cyan'}>{r.o.strategy === 'COVERED_CALL' ? 'CC' : 'CSP'}</Badge></Tooltip>, sort: (r: (typeof rows)[number]) => r.o.strategy },
    { key: 'strike', header: 'Strike', align: 'right' as const, render: (r: (typeof rows)[number]) => fmtPrice(r.o.strike), sort: (r: (typeof rows)[number]) => r.o.strike },
    { key: 'open', header: 'Apertura', render: (r: (typeof rows)[number]) => fmtDate(r.o.openDate), sort: (r: (typeof rows)[number]) => r.o.openDate },
    { key: 'exp', header: 'Vencimiento', render: (r: (typeof rows)[number]) => fmtDate(r.o.expirationDate), sort: (r: (typeof rows)[number]) => r.o.expirationDate },
    { key: 'ctr', header: 'Contr.', align: 'right' as const, render: (r: (typeof rows)[number]) => `${r.o.contracts}×${r.o.multiplier}`, sort: (r: (typeof rows)[number]) => r.o.contracts },
    { key: 'pps', header: 'Prima/acc.', align: 'right' as const, render: (r: (typeof rows)[number]) => fmtPrice(r.o.premiumPerShare) },
    { key: 'prem', header: 'Prima total', align: 'right' as const, render: (r: (typeof rows)[number]) => fmtMoney(r.m.premiumTotal, r.o.currency), sort: (r: (typeof rows)[number]) => toReporting(r.m.premiumTotal, r.o.currency, data.fx) },
    { key: 'cap', header: 'Capital', align: 'right' as const, render: (r: (typeof rows)[number]) => fmtMoney(r.m.capital, r.o.currency, { dp: 0 }), sort: (r: (typeof rows)[number]) => r.m.capital },
    { key: 'ret', header: 'Retorno', align: 'right' as const, render: (r: (typeof rows)[number]) => fmtPct(r.m.returnPct), sort: (r: (typeof rows)[number]) => r.m.returnPct },
    { key: 'ann', header: 'Anualiz.', align: 'right' as const, render: (r: (typeof rows)[number]) => fmtPct(r.m.annualizedPct, { dp: 1 }), sort: (r: (typeof rows)[number]) => r.m.annualizedPct },
    { key: 'day', header: 'Diario', align: 'right' as const, render: (r: (typeof rows)[number]) => fmtPct(r.m.dailyPct, { dp: 3 }), sort: (r: (typeof rows)[number]) => r.m.dailyPct },
  ];

  return (
    <>
      <PageHeader
        title="Opciones"
        description="Ventas de Covered Calls y Cash Secured Puts. La prima se cobra al abrir, pero mientras la opción está abierta la obligación sigue vigente: no se cuenta como beneficio realizado."
        actions={
          <Button leftSection={<IconPlus size={16} />} disabled={!data.accounts.length} onClick={() => setDraft({})}>
            Nueva operación
          </Button>
        }
      />
      {needsUpdate.length > 0 && (
        <Warn title="Opciones vencidas sin actualizar">
          {needsUpdate.map((r) => `${r.o.underlying} ${r.o.optionType} ${r.o.strike} (${fmtDate(r.o.expirationDate)})`).join(', ')}. Indicá si expiraron, fueron asignadas o se cerraron.
        </Warn>
      )}
      {stats.missingFx.length > 0 && <Warn>Totales en {rc} excluyen importes en {stats.missingFx.join(', ')} por falta de tipo de cambio.</Warn>}

      <SimpleGrid cols={{ base: 2, md: 3, xl: 6 }} mb="md">
        <KpiCard label={`Primas cobradas ${today.slice(0, 4)}`} value={fmtMoney(stats.ytd.premiums, rc)} sub={`Histórico: ${fmtMoney(stats.all.premiums, rc)}`} />
        <KpiCard label="Primas en opciones abiertas" value={fmtMoney(stats.openPremium, rc)} sub="Cobradas, no realizadas" hint="Efectivo ya recibido cuya ganancia depende del desenlace de la opción." />
        <KpiCard label="Resultado neto realizado" value={fmtMoney(stats.realized, rc, { sign: true })} color={stats.realized >= 0 ? 'teal.7' : 'red.7'} hint="Opciones cerradas/expiradas/asignadas: prima − recompra − comisiones. En asignadas, el resultado de las acciones va por la posición." />
        <KpiCard label="Capital comprometido" value={fmtMoney(stats.openCapital, rc, { dp: 0 })} sub={`${open.length} abiertas`} />
        <KpiCard label="Retorno promedio" value={fmtPct(stats.avgReturn)} sub={`Anualizado prom.: ${fmtPct(stats.avgAnnual, { dp: 1 })}`} />
        <KpiCard label="Recompras y comisiones" value={fmtMoney(stats.all.buybacks, rc)} sub="Histórico" />
      </SimpleGrid>

      <Tabs defaultValue="open" keepMounted={false}>
        <Tabs.List mb="md">
          <Tabs.Tab value="open">Abiertas ({open.length})</Tabs.Tab>
          <Tabs.Tab value="history">Historial ({history.length})</Tabs.Tab>
          <Tabs.Tab value="monthly">Primas por mes</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="open">
          <DataTable
            rows={open}
            rowKey={(r) => r.o.id}
            initialSort={{ key: 'exp', dir: 'asc' }}
            empty="No hay opciones abiertas"
            rowStyle={(r) => (r.m.needsUpdate ? { background: 'var(--mantine-color-yellow-light)' } : undefined)}
            columns={[
              ...baseCols.slice(0, 4),
              {
                key: 'px',
                header: 'Precio actual',
                align: 'right',
                render: (r) =>
                  r.q ? (
                    <Tooltip label={`Cotización ${fmtDateTime(r.q.marketTime ?? r.q.fetchedAt)} (actualizada ${fromNow(r.q.fetchedAt)})`}>
                      <span>{fmtPrice(r.q.price)}</span>
                    </Tooltip>
                  ) : (
                    <Text size="sm" c="dimmed">sin cotización</Text>
                  ),
                sort: (r) => r.q?.price ?? null,
              },
              {
                key: 'dist',
                header: 'Distancia al strike',
                align: 'right',
                render: (r) =>
                  r.dist ? (
                    <Tooltip label={MONEYNESS_HINT[r.o.strategy === 'COVERED_CALL' ? 'CC' : 'CSP'][r.dist.state](Math.abs(r.dist.cushionPct))}>
                      <Group gap={6} justify="flex-end" wrap="nowrap">
                        <Text size="sm">{fmtPct(Math.abs(r.dist.cushionPct), { dp: 1 })}</Text>
                        <Badge size="sm" variant="light" color={MONEYNESS_COLOR[r.dist.state]}>{r.dist.state === 'ITM' ? 'ITM' : 'OTM'}</Badge>
                      </Group>
                    </Tooltip>
                  ) : (
                    '—'
                  ),
                sort: (r) => r.dist?.cushionPct ?? null,
              },
              ...baseCols.slice(4),
              { key: 'left', header: 'Días rest.', align: 'right', render: (r) => (r.m.needsUpdate ? <Badge color="yellow" size="sm">vencida</Badge> : r.m.daysRemaining), sort: (r) => r.m.daysRemaining },
              { key: 'act', header: '', render: actions },
            ]}
          />
        </Tabs.Panel>
        <Tabs.Panel value="history">
          <DataTable
            rows={history}
            rowKey={(r) => r.o.id}
            initialSort={{ key: 'close', dir: 'desc' }}
            empty="Sin operaciones finalizadas"
            columns={[
              ...baseCols,
              { key: 'status', header: 'Estado', render: (r) => <Badge color={STATUS_COLOR[r.o.status]} variant="light" size="sm">{STATUS_LABEL[r.o.status]}</Badge>, sort: (r) => r.o.status },
              { key: 'close', header: 'Cierre', render: (r) => fmtDate(r.o.closeDate), sort: (r) => r.o.closeDate },
              { key: 'pnl', header: 'Resultado neto', align: 'right', render: (r) => <Pnl value={r.m.realizedPnl} currency={r.o.currency} />, sort: (r) => toReporting(r.m.realizedPnl ?? 0, r.o.currency, data.fx) },
              { key: 'act', header: '', render: actions },
            ]}
          />
        </Tabs.Panel>
        <Tabs.Panel value="monthly">
          <SectionCard title="Ingresos por primas por mes" description={`Últimos 12 meses, en ${rc}. Las primas se imputan al mes de apertura; recompras y comisiones al mes en que ocurren.`}>
            <StackedBars data={stats.monthly.map((m) => ({ label: m.label, premiums: m.premiums }))} series={[{ key: 'premiums', label: 'Primas cobradas' }]} currency={rc} />
            <DataTable
              rows={[...stats.monthly].reverse()}
              rowKey={(m) => m.label}
              columns={[
                { key: 'm', header: 'Mes', render: (m) => m.label },
                { key: 'p', header: 'Primas', align: 'right', render: (m) => fmtMoney(m.premiums, rc) },
                { key: 'c', header: 'Recompras/comisiones', align: 'right', render: (m) => fmtMoney(m.costs, rc) },
                { key: 'n', header: 'Neto', align: 'right', render: (m) => <Pnl value={m.net} currency={rc} /> },
              ]}
            />
          </SectionCard>
        </Tabs.Panel>
      </Tabs>
      {draft && <OptionModal draft={draft} onClose={() => setDraft(null)} />}
      {resolve && <ResolveModal {...resolve} onClose={() => setResolve(null)} />}
    </>
  );
}
