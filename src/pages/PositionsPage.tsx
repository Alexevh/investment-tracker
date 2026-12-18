import { useEffect, useMemo, useState } from 'react';
import { ActionIcon, Badge, Button, Checkbox, Group, Menu, Modal, NumberInput, SegmentedControl, Stack, Tabs, Text, TextInput, Textarea, Tooltip } from '@mantine/core';
import { DateInput } from '@mantine/dates';
import { IconDots, IconEdit, IconPlus, IconSearch, IconTrash } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useData } from '../app/DataContext';
import { useAccountFilter, useValuation } from '../hooks/useAppData';
import { closedSnapshotFor, deleteTrade, saveTrade, setManualQuote, upsertInstrument } from '../db/repositories';
import { heldQuantity } from '../domain/ledger';
import { D, toNum } from '../domain/money';
import { todayISO } from '../domain/dates';
import type { ID, Instrument, Trade, TradeSide } from '../domain/types';
import type { ValuedPosition } from '../domain/valuation';
import { AccountSelect, CurrencyInput, PageHeader, Pnl, QuoteAge, ReportingTotal, TickerInput, Warn, confirmDelete, notifyError, notifyOk } from '../ui/components';
import { DataTable } from '../ui/DataTable';
import { refreshQuotes } from '../services/quotes/quoteService';
import { fmtDate, fmtMoney, fmtNum, fmtPct, fmtPrice, fmtQty } from '../ui/format';

const toDate = (s: string) => (s ? dayjs(s).toDate() : null);
const fromDate = (d: Date | string | null) => (d ? dayjs(d).format('YYYY-MM-DD') : '');

export interface TradeDraft {
  id?: ID;
  accountId?: ID;
  ticker?: string;
  side?: TradeSide;
  quantity?: number;
  price?: number;
  fees?: number;
  currency?: string;
  date?: string;
  affectsCash?: boolean;
  notes?: string;
  createdAt?: string;
}

export function TradeModal({ draft, onClose }: { draft: TradeDraft; onClose: () => void }) {
  const data = useData();
  const inst0 = data.instruments.find((i) => i.ticker === draft.ticker);
  const [f, setF] = useState({
    accountId: draft.accountId ?? data.accounts[0]?.id ?? '',
    ticker: draft.ticker ?? '',
    name: inst0?.name ?? '',
    side: draft.side ?? ('BUY' as TradeSide),
    quantity: (draft.quantity ?? '') as number | string,
    price: (draft.price ?? '') as number | string,
    fees: (draft.fees ?? 0) as number | string,
    currency: draft.currency ?? inst0?.currency ?? data.accounts.find((a) => a.id === draft.accountId)?.baseCurrency ?? 'USD',
    date: draft.date ?? todayISO(),
    affectsCash: draft.affectsCash ?? true,
    notes: draft.notes ?? '',
  });
  const [closedWarn, setClosedWarn] = useState(false);
  // Por defecto se carga el IMPORTE TOTAL de la operación; el precio por acción se calcula.
  const [priceMode, setPriceMode] = useState<'unit' | 'total'>('total');
  const [totalInput, setTotalInput] = useState<number | string>(
    draft.quantity !== undefined && draft.price !== undefined ? toNum(D(draft.quantity).times(draft.price), 6) : '',
  );
  const unitFromTotal = totalInput !== '' && Number(f.quantity) > 0 ? toNum(D(Number(totalInput)).div(Number(f.quantity))) : null;
  const unitPrice: number | string = priceMode === 'unit' ? f.price : (unitFromTotal ?? '');
  useEffect(() => {
    void closedSnapshotFor(f.date).then((s) => setClosedWarn(!!s));
  }, [f.date]);

  const held = useMemo(() => heldQuantity(data.ledger.trades, f.accountId, f.ticker.trim().toUpperCase(), f.date, draft.id), [data.ledger.trades, f.accountId, f.ticker, f.date, draft.id]);
  const total = f.quantity !== '' && unitPrice !== '' ? toNum(D(Number(f.quantity)).times(Number(unitPrice)).plus(f.side === 'BUY' ? Number(f.fees || 0) : -Number(f.fees || 0))) : null;

  const submit = async () => {
    try {
      if (f.name.trim() || !data.instruments.find((i) => i.ticker === f.ticker.trim().toUpperCase())) {
        await upsertInstrument({ ticker: f.ticker, name: f.name || f.ticker, currency: f.currency });
      }
      await saveTrade({
        id: draft.id,
        createdAt: draft.createdAt,
        accountId: f.accountId,
        ticker: f.ticker,
        side: f.side,
        quantity: Number(f.quantity),
        price: Number(unitPrice),
        fees: Number(f.fees || 0),
        currency: f.currency,
        date: f.date,
        affectsCash: f.affectsCash,
        notes: f.notes || undefined,
      });
      notifyOk(f.side === 'BUY' ? 'Compra registrada' : 'Venta registrada');
      // Alta de posición: consultar la cotización online de inmediato (fuera del intervalo de 2 h).
      if (f.side === 'BUY') void refreshQuotes([f.ticker.trim().toUpperCase()], { force: true });
      onClose();
    } catch (e) {
      notifyError(e);
    }
  };

  return (
    <Modal opened onClose={onClose} title={draft.id ? 'Editar operación' : 'Registrar operación de acciones'} size="lg">
      <Stack>
        <SegmentedControl
          data={[
            { value: 'BUY', label: 'Compra / alta de posición' },
            { value: 'SELL', label: 'Venta' },
          ]}
          value={f.side}
          onChange={(v) => setF({ ...f, side: v as TradeSide })}
        />
        <AccountSelect accounts={data.accounts} brokers={data.brokers} required value={f.accountId} onChange={(v) => setF({ ...f, accountId: v ?? '' })} />
        <Group grow align="flex-start">
          <TickerInput required instruments={data.instruments} value={f.ticker} onChange={(t) => setF((s) => ({ ...s, ticker: t }))} onPick={(i: Instrument) => setF((s) => ({ ...s, name: i.name, currency: i.currency }))} />
          <TextInput label="Empresa" placeholder="Apple Inc." value={f.name} onChange={(e) => setF({ ...f, name: e.currentTarget.value })} />
        </Group>
        <Group grow align="flex-start">
          <NumberInput label="Cantidad de acciones" required min={0} decimalScale={6} thousandSeparator="." decimalSeparator="," value={f.quantity} onChange={(v) => setF({ ...f, quantity: v })} description={f.side === 'SELL' ? `Disponible a esa fecha: ${fmtQty(held)}` : undefined} />
          <Stack gap={4}>
            <NumberInput
              label={priceMode === 'unit' ? (f.side === 'BUY' ? 'Precio de UNA acción' : 'Precio de venta de UNA acción') : f.side === 'BUY' ? 'Total pagado por todas las acciones (sin comisiones)' : 'Total cobrado por todas las acciones (sin comisiones)'}
              required
              min={0}
              decimalScale={6}
              thousandSeparator="."
              decimalSeparator=","
              value={priceMode === 'unit' ? f.price : totalInput}
              onChange={(v) => (priceMode === 'unit' ? setF({ ...f, price: v }) : setTotalInput(v))}
              description={
                priceMode === 'unit'
                  ? f.side === 'BUY'
                    ? 'Precio de UNA acción. Para una posición existente: su precio medio por acción.'
                    : undefined
                  : unitFromTotal !== null
                    ? `Precio por acción resultante: ${fmtNum(unitFromTotal, 2, 6)}`
                    : 'Ingresá también la cantidad'
              }
            />
            <SegmentedControl
              size="xs"
              value={priceMode}
              onChange={(v) => {
                // Conserva el valor al cambiar de modo.
                if (v === 'unit' && unitFromTotal !== null) setF((x) => ({ ...x, price: unitFromTotal }));
                if (v === 'total' && f.price !== '' && f.quantity !== '') setTotalInput(toNum(D(Number(f.quantity)).times(Number(f.price)), 6));
                setPriceMode(v as 'unit' | 'total');
              }}
              data={[
                { value: 'total', label: 'Importe total' },
                { value: 'unit', label: 'Precio por acción' },
              ]}
            />
          </Stack>
        </Group>
        <Group grow align="flex-start">
          <NumberInput label="Comisiones" min={0} decimalScale={4} thousandSeparator="." decimalSeparator="," value={f.fees} onChange={(v) => setF({ ...f, fees: v })} />
          <CurrencyInput required value={f.currency} onChange={(v) => setF({ ...f, currency: v })} />
          <DateInput label={f.side === 'BUY' ? 'Fecha de adquisición' : 'Fecha de venta'} required valueFormat="DD/MM/YYYY" value={toDate(f.date)} onChange={(d) => setF({ ...f, date: fromDate(d) })} />
        </Group>
        <Checkbox
          label={f.side === 'BUY' ? 'Descontar el importe del efectivo de la cuenta' : 'Acreditar el importe en el efectivo de la cuenta'}
          description="Desmarcalo al cargar posiciones que ya tenías (el efectivo se fija aparte en Cuentas → Fijar saldo)."
          checked={f.affectsCash}
          onChange={(e) => setF({ ...f, affectsCash: e.currentTarget.checked })}
        />
        <Textarea label="Observaciones" value={f.notes} onChange={(e) => setF({ ...f, notes: e.currentTarget.value })} />
        {closedWarn && <Warn>La fecha pertenece a un mes con snapshot cerrado. El snapshot histórico no se modificará automáticamente (podés corregirlo desde Histórico).</Warn>}
        <Group justify="space-between">
          <Text size="sm" c="dimmed">
            {total !== null && unitPrice !== '' && (
              <>
                {fmtQty(Number(f.quantity))} acciones × {fmtNum(Number(unitPrice), 2, 6)} = <b>{fmtMoney(total, f.currency || 'USD')}</b> {f.side === 'BUY' ? 'de costo total' : 'netos'}
                {Number(f.fees || 0) ? ' (con comisiones)' : ''}
              </>
            )}
          </Text>
          <Button onClick={submit}>Guardar</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

function InstrumentModal({ ticker, onClose }: { ticker: string; onClose: () => void }) {
  const data = useData();
  const inst = data.instruments.find((i) => i.ticker === ticker);
  const q = data.quotes.get(ticker);
  const [f, setF] = useState({ name: inst?.name ?? ticker, currency: inst?.currency ?? 'USD', quoteSymbol: inst?.quoteSymbol ?? '', manualPrice: '' as number | string });
  const submit = async () => {
    try {
      await upsertInstrument({ ticker, name: f.name, currency: f.currency, quoteSymbol: f.quoteSymbol });
      if (f.manualPrice !== '') await setManualQuote(ticker, Number(f.manualPrice), f.currency);
      notifyOk('Guardado');
      onClose();
    } catch (e) {
      notifyError(e);
    }
  };
  return (
    <Modal opened onClose={onClose} title={`Instrumento ${ticker}`}>
      <Stack>
        <TextInput label="Nombre de la empresa" value={f.name} onChange={(e) => setF({ ...f, name: e.currentTarget.value })} />
        <CurrencyInput label="Moneda de cotización" value={f.currency} onChange={(v) => setF({ ...f, currency: v })} />
        <TextInput
          label="Símbolo para el proveedor de cotizaciones"
          description="Opcional. Para mercados no estadounidenses según el proveedor (p.ej. Finnhub: SAN.MC; Twelve Data: SAN:XMAD)."
          placeholder={ticker}
          value={f.quoteSymbol}
          onChange={(e) => setF({ ...f, quoteSymbol: e.currentTarget.value })}
        />
        <NumberInput
          label="Cotización manual"
          description={`Actual: ${q ? `${fmtPrice(q.price)} (${q.manual ? 'manual' : q.provider})` : 'sin cotización'}. Se reemplaza en el próximo refresco exitoso.`}
          min={0}
          decimalScale={6}
          decimalSeparator=","
          thousandSeparator="."
          value={f.manualPrice}
          onChange={(v) => setF({ ...f, manualPrice: v })}
        />
        <Group justify="flex-end">
          <Button onClick={submit}>Guardar</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

export function PositionsPage() {
  const data = useData();
  const filter = useAccountFilter(data);
  const v = useValuation(data, filter);
  const [search, setSearch] = useState('');
  const [tradeDraft, setTradeDraft] = useState<TradeDraft | null>(null);
  const [instTicker, setInstTicker] = useState<string | null>(null);
  const rc = data.settings.reportingCurrency;
  const stale = data.settings.staleAfterMinutes;

  const match = (p: { ticker: string; name?: string }) => !search || p.ticker.includes(search.toUpperCase()) || (p.name ?? '').toLowerCase().includes(search.toLowerCase());
  const positions = (v?.positions ?? []).filter(match);
  const closed = (v?.closedPositions ?? []).filter(match);
  const accName = (id: string) => {
    const a = data.accounts.find((x) => x.id === id);
    return a ? `${data.brokers.find((b) => b.id === a.brokerId)?.name ?? ''} · ${a.name}` : '—';
  };
  const trades = data.ledger.trades
    .filter((t) => (!filter || filter.has(t.accountId)) && match(t))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

  if (data.accounts.length === 0) {
    return (
      <>
        <PageHeader title="Posiciones" />
        <Warn title="Primero creá un broker y una cuenta">Las posiciones siempre pertenecen a una cuenta. Andá a “Cuentas y Cash”.</Warn>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Posiciones"
        description="Cada posición es el resultado de sus compras y ventas (precio medio ponderado). La misma empresa puede estar en varias cuentas."
        actions={
          <>
            <TextInput size="sm" placeholder="Buscar ticker o empresa" leftSection={<IconSearch size={14} />} value={search} onChange={(e) => setSearch(e.currentTarget.value)} />
            <Button leftSection={<IconPlus size={16} />} onClick={() => setTradeDraft({})}>
              Registrar operación
            </Button>
          </>
        }
      />
      {v && v.missingQuotes.length > 0 && (
        <Warn>Sin cotización: {v.missingQuotes.join(', ')}. Se valúan al costo hasta obtener precio (podés cargar uno manual desde el menú de la fila).</Warn>
      )}
      <Tabs defaultValue="open" keepMounted={false}>
        <Tabs.List mb="md">
          <Tabs.Tab value="open">Abiertas ({positions.length})</Tabs.Tab>
          <Tabs.Tab value="closed">Cerradas ({closed.length})</Tabs.Tab>
          <Tabs.Tab value="trades">Operaciones ({trades.length})</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="open">
          <PositionsTable positions={positions} rc={rc} stale={stale} onTrade={setTradeDraft} onInstrument={setInstTicker} />
          {v && (
            <Group justify="flex-end" mt="sm" gap="xl">
              <Text size="sm">
                Valor de mercado: <b><ReportingTotal value={v.totals.positionsValue} currency={rc} missingFx={v.missingFx} /></b>
              </Text>
              <Text size="sm">
                No realizado: <Pnl value={v.totals.unrealizedPnl} currency={rc} /> ({fmtPct(v.totals.unrealizedPct, { sign: true })})
              </Text>
            </Group>
          )}
        </Tabs.Panel>
        <Tabs.Panel value="closed">
          <DataTable
            rows={closed}
            rowKey={(p) => p.key}
            empty="Sin posiciones cerradas"
            columns={[
              { key: 'ticker', header: 'Ticker', render: (p) => <b>{p.ticker}</b>, sort: (p) => p.ticker },
              { key: 'name', header: 'Empresa', render: (p) => p.name, sort: (p) => p.name },
              { key: 'acc', header: 'Cuenta', render: (p) => accName(p.accountId) },
              { key: 'last', header: 'Última operación', render: (p) => fmtDate(p.lastDate), sort: (p) => p.lastDate },
              { key: 'real', header: 'Ganancia realizada', align: 'right', render: (p) => <Pnl value={p.realizedPnl} currency={p.currency} />, sort: (p) => p.realizedPnl },
            ]}
          />
        </Tabs.Panel>
        <Tabs.Panel value="trades">
          <DataTable
            rows={trades}
            rowKey={(t) => t.id}
            empty="Sin operaciones"
            columns={[
              { key: 'date', header: 'Fecha', render: (t) => fmtDate(t.date), sort: (t) => t.date },
              { key: 'side', header: 'Tipo', render: (t) => <Badge color={t.side === 'BUY' ? 'blue' : 'grape'} variant="light" size="sm">{t.side === 'BUY' ? 'Compra' : 'Venta'}</Badge>, sort: (t) => t.side },
              { key: 'ticker', header: 'Ticker', render: (t) => <b>{t.ticker}</b>, sort: (t) => t.ticker },
              { key: 'acc', header: 'Cuenta', render: (t) => accName(t.accountId) },
              { key: 'qty', header: 'Cantidad', align: 'right', render: (t) => fmtQty(t.quantity), sort: (t) => t.quantity },
              { key: 'price', header: 'Precio', align: 'right', render: (t) => fmtPrice(t.price, t.currency), sort: (t) => t.price },
              { key: 'fees', header: 'Comisión', align: 'right', render: (t) => fmtMoney(t.fees, t.currency) },
              {
                key: 'flags',
                header: '',
                render: (t) => (
                  <Group gap={4}>
                    {!t.affectsCash && <Tooltip label="No afecta el efectivo (alta de posición existente)"><Badge size="xs" variant="outline" color="gray">sin cash</Badge></Tooltip>}
                    {t.origin && <Tooltip label="Generada por asignación de opción"><Badge size="xs" variant="outline" color="orange">asignación</Badge></Tooltip>}
                  </Group>
                ),
              },
              {
                key: 'act',
                header: '',
                render: (t: Trade) =>
                  t.origin ? null : (
                    <Group gap={2} wrap="nowrap">
                      <ActionIcon size="sm" variant="subtle" color="gray" onClick={() => setTradeDraft(t)} aria-label="Editar">
                        <IconEdit size={14} />
                      </ActionIcon>
                      <ActionIcon size="sm" variant="subtle" color="red" onClick={() => confirmDelete(`la operación de ${t.ticker} del ${fmtDate(t.date)}`, () => deleteTrade(t.id))} aria-label="Eliminar">
                        <IconTrash size={14} />
                      </ActionIcon>
                    </Group>
                  ),
              },
            ]}
          />
        </Tabs.Panel>
      </Tabs>
      {tradeDraft && <TradeModal draft={tradeDraft} onClose={() => setTradeDraft(null)} />}
      {instTicker && <InstrumentModal ticker={instTicker} onClose={() => setInstTicker(null)} />}
    </>
  );
}

export function PositionsTable({
  positions,
  rc,
  stale,
  onTrade,
  onInstrument,
  compact,
}: {
  positions: ValuedPosition[];
  rc: string;
  stale: number;
  onTrade?: (d: TradeDraft) => void;
  onInstrument?: (ticker: string) => void;
  compact?: boolean;
}) {
  return (
    <DataTable
      rows={positions}
      rowKey={(p) => p.key}
      initialSort={{ key: 'weight', dir: 'desc' }}
      empty="Sin posiciones abiertas. Registrá una compra para empezar."
      columns={[
        { key: 'ticker', header: 'Ticker', render: (p) => <b>{p.ticker}</b>, sort: (p) => p.ticker },
        { key: 'name', header: 'Empresa', render: (p) => <Text size="sm" maw={180} truncate>{p.name}</Text>, sort: (p) => p.name },
        { key: 'acc', header: 'Cuenta', render: (p) => <Text size="sm" c="dimmed">{p.brokerName} · {p.accountName}</Text>, sort: (p) => `${p.brokerName}${p.accountName}` },
        { key: 'qty', header: 'Cantidad', align: 'right', render: (p) => fmtQty(p.quantity), sort: (p) => p.quantity },
        { key: 'avg', header: 'Precio medio (por acción)', align: 'right', render: (p) => fmtPrice(p.avgCost, p.currency), sort: (p) => p.avgCost },
        { key: 'cost', header: 'Costo total', align: 'right', render: (p) => fmtMoney(p.costBasis, p.currency), sort: (p) => p.costBasisReporting },
        {
          key: 'price',
          header: 'Cotización',
          align: 'right',
          render: (p) => (
            <Group gap={6} justify="flex-end" wrap="nowrap">
              {!compact && <QuoteAge quote={p.quote} staleAfterMinutes={stale} />}
              <span>{fmtPrice(p.price, p.currency)}</span>
            </Group>
          ),
          sort: (p) => p.price,
        },
        { key: 'mv', header: 'Valor de mercado', align: 'right', render: (p) => fmtMoney(p.marketValue, p.currency), sort: (p) => p.marketValueReporting },
        { key: 'pnl', header: 'G/P', align: 'right', render: (p) => <Pnl value={p.unrealizedPnl} currency={p.currency} />, sort: (p) => p.unrealizedPnlReporting },
        { key: 'pnlPct', header: 'G/P %', align: 'right', render: (p) => <Pnl value={p.unrealizedPct} pct />, sort: (p) => p.unrealizedPct },
        { key: 'weight', header: 'Peso', align: 'right', render: (p) => fmtPct(p.weightPct), sort: (p) => p.weightPct },
        ...(onTrade
          ? [
              {
                key: 'act',
                header: '',
                render: (p: ValuedPosition) => (
                  <Menu position="bottom-end" withinPortal>
                    <Menu.Target>
                      <ActionIcon size="sm" variant="subtle" color="gray" aria-label="Acciones">
                        <IconDots size={14} />
                      </ActionIcon>
                    </Menu.Target>
                    <Menu.Dropdown>
                      <Menu.Item onClick={() => onTrade({ accountId: p.accountId, ticker: p.ticker, side: 'BUY', currency: p.currency })}>Comprar más</Menu.Item>
                      <Menu.Item onClick={() => onTrade({ accountId: p.accountId, ticker: p.ticker, side: 'SELL', currency: p.currency, quantity: p.quantity, price: p.price ?? undefined })}>Vender</Menu.Item>
                      <Menu.Item onClick={() => onInstrument?.(p.ticker)}>Datos del instrumento / precio manual</Menu.Item>
                    </Menu.Dropdown>
                  </Menu>
                ),
              },
            ]
          : []),
      ]}
      footer={
        compact ? undefined : (
          <tr>
            <td colSpan={12}>
              <Text size="xs" c="dimmed" p={4}>
                Importes en la moneda de cada posición; ordenamiento y peso calculados en {rc}.
              </Text>
            </td>
          </tr>
        )
      }
    />
  );
}
