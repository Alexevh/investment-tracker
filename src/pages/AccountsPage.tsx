import { useMemo, useState } from 'react';
import { ActionIcon, Badge, Button, Card, Group, Modal, NumberInput, Select, SimpleGrid, Stack, Text, TextInput, Textarea, Tooltip } from '@mantine/core';
import { DateInput } from '@mantine/dates';
import { IconEdit, IconPlus, IconScale, IconTrash, IconArrowsExchange } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useData } from '../app/DataContext';
import { useValuation } from '../hooks/useAppData';
import { deleteAccount, deleteBroker, deleteCashMovement, saveAccount, saveBroker, saveCashMovement, setCashBalance } from '../db/repositories';
import { cashEvents, type CashEventKind } from '../domain/ledger';
import { D, toNum } from '../domain/money';
import { todayISO } from '../domain/dates';
import type { Account, Broker, CashMovementType, ID } from '../domain/types';
import { AccountSelect, CurrencyInput, EmptyState, PageHeader, SectionCard, confirmDelete, notifyError, notifyOk } from '../ui/components';
import { DataTable } from '../ui/DataTable';
import { fmtDate, fmtMoney, fmtMulti, pnlColor } from '../ui/format';

const toDate = (s: string | null | undefined) => (s ? dayjs(s).toDate() : null);
const fromDate = (d: Date | string | null) => (d ? dayjs(d).format('YYYY-MM-DD') : '');

function BrokerModal({ broker, onClose }: { broker: Partial<Broker> | null; onClose: () => void }) {
  const [name, setName] = useState(broker?.name ?? '');
  const [notes, setNotes] = useState(broker?.notes ?? '');
  const submit = async () => {
    try {
      await saveBroker({ ...broker, name, notes });
      notifyOk('Broker guardado');
      onClose();
    } catch (e) {
      notifyError(e);
    }
  };
  return (
    <Modal opened onClose={onClose} title={broker?.id ? 'Editar broker' : 'Nuevo broker'}>
      <Stack>
        <TextInput label="Nombre" placeholder="Interactive Brokers" required value={name} onChange={(e) => setName(e.currentTarget.value)} data-autofocus />
        <Textarea label="Notas" value={notes} onChange={(e) => setNotes(e.currentTarget.value)} />
        <Group justify="flex-end">
          <Button onClick={submit}>Guardar</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

function AccountModal({ account, brokers, onClose }: { account: Partial<Account>; brokers: Broker[]; onClose: () => void }) {
  const [f, setF] = useState({ name: account.name ?? '', brokerId: account.brokerId ?? brokers[0]?.id ?? '', baseCurrency: account.baseCurrency ?? 'USD', notes: account.notes ?? '' });
  const submit = async () => {
    try {
      await saveAccount({ ...account, ...f });
      notifyOk('Cuenta guardada');
      onClose();
    } catch (e) {
      notifyError(e);
    }
  };
  return (
    <Modal opened onClose={onClose} title={account.id ? 'Editar cuenta' : 'Nueva cuenta'}>
      <Stack>
        <Select label="Broker" required data={brokers.map((b) => ({ value: b.id, label: b.name }))} value={f.brokerId} onChange={(v) => setF({ ...f, brokerId: v ?? '' })} />
        <TextInput label="Nombre de la cuenta" required placeholder="Cuenta 1" value={f.name} onChange={(e) => setF({ ...f, name: e.currentTarget.value })} />
        <CurrencyInput label="Moneda base" required value={f.baseCurrency} onChange={(v) => setF({ ...f, baseCurrency: v })} />
        <Textarea label="Notas" value={f.notes} onChange={(e) => setF({ ...f, notes: e.currentTarget.value })} />
        <Group justify="flex-end">
          <Button onClick={submit}>Guardar</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

const MOVEMENT_LABEL: Record<CashMovementType, string> = {
  DEPOSIT: 'Depósito',
  WITHDRAWAL: 'Retiro',
  FEE: 'Comisión / gasto',
  INTEREST: 'Interés cobrado',
  ADJUSTMENT: 'Ajuste de saldo',
};

function CashMovementModal({ accountId, onClose }: { accountId: ID | null; onClose: () => void }) {
  const data = useData();
  const acc = data.accounts.find((a) => a.id === accountId);
  const [f, setF] = useState({ accountId: accountId ?? '', type: 'DEPOSIT' as CashMovementType, amount: 0 as number | string, currency: acc?.baseCurrency ?? 'USD', date: todayISO(), notes: '' });
  const submit = async () => {
    try {
      await saveCashMovement({ accountId: f.accountId, type: f.type, amount: Number(f.amount), currency: f.currency, date: f.date, notes: f.notes || undefined });
      notifyOk('Movimiento registrado');
      onClose();
    } catch (e) {
      notifyError(e);
    }
  };
  return (
    <Modal opened onClose={onClose} title="Movimiento de efectivo">
      <Stack>
        <AccountSelect accounts={data.accounts} brokers={data.brokers} required value={f.accountId} onChange={(v) => setF({ ...f, accountId: v ?? '', currency: data.accounts.find((a) => a.id === v)?.baseCurrency ?? f.currency })} />
        <Select label="Tipo" data={(['DEPOSIT', 'WITHDRAWAL', 'FEE', 'INTEREST'] as const).map((t) => ({ value: t, label: MOVEMENT_LABEL[t] }))} value={f.type} onChange={(v) => setF({ ...f, type: (v as CashMovementType) ?? 'DEPOSIT' })} />
        <Group grow>
          <NumberInput label="Importe" required min={0} decimalScale={4} thousandSeparator="." decimalSeparator="," value={f.amount} onChange={(v) => setF({ ...f, amount: v })} />
          <CurrencyInput value={f.currency} onChange={(v) => setF({ ...f, currency: v })} required />
        </Group>
        <DateInput label="Fecha" required valueFormat="DD/MM/YYYY" value={toDate(f.date)} onChange={(d) => setF({ ...f, date: fromDate(d) })} />
        <TextInput label="Observaciones" value={f.notes} onChange={(e) => setF({ ...f, notes: e.currentTarget.value })} />
        <Group justify="flex-end">
          <Button onClick={submit}>Registrar</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

function SetBalanceModal({ accountId, onClose }: { accountId: ID; onClose: () => void }) {
  const data = useData();
  const acc = data.accounts.find((a) => a.id === accountId)!;
  const [currency, setCurrency] = useState(acc.baseCurrency);
  const [target, setTarget] = useState<number | string>('');
  const [date, setDate] = useState(todayISO());
  const current = useMemo(() => {
    const bag = cashEvents(data.ledger).filter((e) => e.accountId === accountId && e.currency === currency && e.date <= date);
    return toNum(bag.reduce((a, e) => a.plus(e.amount), D(0)));
  }, [data.ledger, accountId, currency, date]);
  const submit = async () => {
    try {
      const diff = await setCashBalance(accountId, currency, Number(target), date);
      notifyOk(diff === 0 ? 'El saldo ya era ese' : `Ajuste registrado: ${fmtMoney(diff, currency, { sign: true })}`);
      onClose();
    } catch (e) {
      notifyError(e);
    }
  };
  return (
    <Modal opened onClose={onClose} title={`Fijar saldo de efectivo · ${acc.name}`}>
      <Stack>
        <Text size="sm" c="dimmed">
          Registra un movimiento de ajuste por la diferencia entre el saldo calculado y el saldo real. Útil para la carga inicial o para conciliar con el broker. No modifica el historial.
        </Text>
        <Group grow>
          <CurrencyInput value={currency} onChange={setCurrency} />
          <DateInput label="A la fecha" valueFormat="DD/MM/YYYY" value={toDate(date)} onChange={(d) => setDate(fromDate(d))} />
        </Group>
        <Text size="sm">
          Saldo calculado: <b>{fmtMoney(current, currency)}</b>
        </Text>
        <NumberInput label="Saldo real" required decimalScale={4} thousandSeparator="." decimalSeparator="," value={target} onChange={setTarget} />
        {target !== '' && (
          <Text size="sm">
            Ajuste: <Text span c={pnlColor(Number(target) - current)}>{fmtMoney(toNum(D(Number(target)).minus(current)), currency, { sign: true })}</Text>
          </Text>
        )}
        <Group justify="flex-end">
          <Button onClick={submit} disabled={target === ''}>
            Registrar ajuste
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

const KIND_LABEL: Record<CashEventKind, string> = {
  TRADE_BUY: 'Compra',
  TRADE_SELL: 'Venta',
  DEPOSIT: 'Depósito',
  WITHDRAWAL: 'Retiro',
  FEE: 'Comisión',
  INTEREST: 'Interés',
  ADJUSTMENT: 'Ajuste',
  DIVIDEND: 'Dividendo',
  OPTION_PREMIUM: 'Prima opción',
  OPTION_FEES: 'Comisión opción',
  OPTION_BUYBACK: 'Recompra opción',
};

export function AccountsPage() {
  const data = useData();
  const valuation = useValuation(data, null);
  const [brokerModal, setBrokerModal] = useState<Partial<Broker> | null>(null);
  const [accountModal, setAccountModal] = useState<Partial<Account> | null>(null);
  const [cashModal, setCashModal] = useState<{ accountId: ID | null } | null>(null);
  const [balanceModal, setBalanceModal] = useState<ID | null>(null);
  const [historyAccount, setHistoryAccount] = useState<string | null>(null);

  const cashByAccount = new Map(valuation?.accounts.map((a) => [a.accountId, a]));
  const posByAccount = new Map<string, number>();
  valuation?.positions.forEach((p) => posByAccount.set(p.accountId, (posByAccount.get(p.accountId) ?? 0) + 1));

  const events = useMemo(() => {
    const manual = new Set(data.ledger.cashMovements.map((m) => m.id));
    return cashEvents(data.ledger)
      .filter((e) => !historyAccount || e.accountId === historyAccount)
      .map((e, i) => ({ ...e, i, manual: manual.has(e.refId) }))
      .reverse();
  }, [data.ledger, historyAccount]);
  const accName = (id: string) => data.accounts.find((a) => a.id === id)?.name ?? '—';

  return (
    <>
      <PageHeader
        title="Cuentas y Cash"
        description="Brokers, cuentas y saldos de efectivo. El efectivo se calcula a partir de todas las operaciones registradas."
        actions={
          <>
            <Button variant="default" leftSection={<IconPlus size={16} />} onClick={() => setBrokerModal({})}>
              Broker
            </Button>
            <Button variant="default" leftSection={<IconPlus size={16} />} disabled={!data.brokers.length} onClick={() => setAccountModal({})}>
              Cuenta
            </Button>
            <Button leftSection={<IconArrowsExchange size={16} />} disabled={!data.accounts.length} onClick={() => setCashModal({ accountId: null })}>
              Movimiento de efectivo
            </Button>
          </>
        }
      />

      {data.brokers.length === 0 && <EmptyState>Empezá creando un broker (p.ej. “Interactive Brokers”) y luego sus cuentas.</EmptyState>}

      <Stack gap="md">
        {data.brokers.map((b) => {
          const accounts = data.accounts.filter((a) => a.brokerId === b.id);
          return (
            <Card key={b.id} withBorder radius="md">
              <Group justify="space-between" mb="sm">
                <Group gap="xs">
                  <Text fw={700} size="lg">
                    {b.name}
                  </Text>
                  <Badge variant="light" color="gray">
                    {accounts.length} cuenta{accounts.length === 1 ? '' : 's'}
                  </Badge>
                </Group>
                <Group gap={4}>
                  <Button size="xs" variant="subtle" leftSection={<IconPlus size={14} />} onClick={() => setAccountModal({ brokerId: b.id })}>
                    Cuenta
                  </Button>
                  <ActionIcon variant="subtle" color="gray" onClick={() => setBrokerModal(b)} aria-label="Editar broker">
                    <IconEdit size={16} />
                  </ActionIcon>
                  <ActionIcon variant="subtle" color="red" onClick={() => confirmDelete(`el broker ${b.name}`, () => deleteBroker(b.id))} aria-label="Eliminar broker">
                    <IconTrash size={16} />
                  </ActionIcon>
                </Group>
              </Group>
              {accounts.length === 0 ? (
                <Text size="sm" c="dimmed">
                  Sin cuentas.
                </Text>
              ) : (
                <SimpleGrid cols={{ base: 1, md: 2, xl: 3 }}>
                  {accounts.map((a) => {
                    const c = cashByAccount.get(a.id);
                    return (
                      <Card key={a.id} withBorder radius="md" p="sm" bg="var(--mantine-color-default-hover)">
                        <Group justify="space-between" wrap="nowrap">
                          <div>
                            <Text fw={600}>{a.name}</Text>
                            <Text size="xs" c="dimmed">
                              Moneda base {a.baseCurrency} · {posByAccount.get(a.id) ?? 0} posiciones
                            </Text>
                          </div>
                          <Group gap={2} wrap="nowrap">
                            <Tooltip label="Fijar saldo (ajuste)">
                              <ActionIcon variant="subtle" color="gray" onClick={() => setBalanceModal(a.id)} aria-label="Fijar saldo">
                                <IconScale size={16} />
                              </ActionIcon>
                            </Tooltip>
                            <ActionIcon variant="subtle" color="gray" onClick={() => setAccountModal(a)} aria-label="Editar cuenta">
                              <IconEdit size={16} />
                            </ActionIcon>
                            <ActionIcon variant="subtle" color="red" onClick={() => confirmDelete(`la cuenta ${a.name}`, () => deleteAccount(a.id))} aria-label="Eliminar cuenta">
                              <IconTrash size={16} />
                            </ActionIcon>
                          </Group>
                        </Group>
                        <Text size="xs" c="dimmed" mt="sm">
                          Cash disponible
                        </Text>
                        <Text fw={600} style={{ fontVariantNumeric: 'tabular-nums' }}>
                          {c && Object.keys(c.cash).length ? fmtMulti(c.cash) : fmtMoney(0, a.baseCurrency)}
                        </Text>
                        <Group gap="xs" mt="xs">
                          <Button size="compact-xs" variant="light" onClick={() => setCashModal({ accountId: a.id })}>
                            Depósito / retiro
                          </Button>
                          <Button size="compact-xs" variant="subtle" onClick={() => setHistoryAccount(a.id)}>
                            Ver historial
                          </Button>
                        </Group>
                      </Card>
                    );
                  })}
                </SimpleGrid>
              )}
            </Card>
          );
        })}

        {data.accounts.length > 0 && (
          <SectionCard
            title="Historial de efectivo"
            description="Todos los movimientos que afectan el efectivo: operaciones, dividendos, primas, depósitos y ajustes."
            actions={<AccountSelect accounts={data.accounts} brokers={data.brokers} label={undefined} placeholder="Todas las cuentas" clearable size="xs" w={240} value={historyAccount} onChange={setHistoryAccount} />}
          >
            <DataTable
              rows={events}
              rowKey={(e) => `${e.refId}-${e.kind}-${e.i}`}
              maxHeight={480}
              columns={[
                { key: 'date', header: 'Fecha', render: (e) => fmtDate(e.date), sort: (e) => e.date },
                { key: 'acc', header: 'Cuenta', render: (e) => accName(e.accountId) },
                { key: 'kind', header: 'Tipo', render: (e) => <Badge variant="light" color="gray" size="sm">{KIND_LABEL[e.kind]}</Badge>, sort: (e) => e.kind },
                { key: 'desc', header: 'Detalle', render: (e) => e.description },
                { key: 'amount', header: 'Importe', align: 'right', render: (e) => <Text span c={pnlColor(e.amount)} size="sm">{fmtMoney(e.amount, e.currency, { sign: true })}</Text>, sort: (e) => e.amount },
                {
                  key: 'act',
                  header: '',
                  render: (e) =>
                    e.manual ? (
                      <ActionIcon size="sm" variant="subtle" color="red" onClick={() => confirmDelete('este movimiento de efectivo', () => deleteCashMovement(e.refId))} aria-label="Eliminar">
                        <IconTrash size={14} />
                      </ActionIcon>
                    ) : null,
                },
              ]}
            />
          </SectionCard>
        )}
      </Stack>

      {brokerModal && <BrokerModal broker={brokerModal} onClose={() => setBrokerModal(null)} />}
      {accountModal && <AccountModal account={accountModal} brokers={data.brokers} onClose={() => setAccountModal(null)} />}
      {cashModal && <CashMovementModal accountId={cashModal.accountId} onClose={() => setCashModal(null)} />}
      {balanceModal && <SetBalanceModal accountId={balanceModal} onClose={() => setBalanceModal(null)} />}
    </>
  );
}
