import { useMemo, type ReactNode } from 'react';
import { Alert, Autocomplete, Badge, Card, Group, Paper, Select, Stack, Text, Title, Tooltip, type ComboboxItemGroup, type SelectProps } from '@mantine/core';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { IconAlertTriangle, IconChevronDown, IconChevronRight, IconInfoCircle } from '@tabler/icons-react';
import type { Account, Broker, Instrument, Quote } from '../domain/types';
import { COMMON_CURRENCIES } from '../domain/fx';
import { fmtDateTime, fmtMoney, fmtPct, fromNow, pnlColor } from './format';

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <Group justify="space-between" align="flex-end" mb="lg" wrap="wrap">
      <div>
        <Title order={2}>{title}</Title>
        {description && (
          <Text c="dimmed" size="sm" mt={4}>
            {description}
          </Text>
        )}
      </div>
      {actions && <Group gap="xs">{actions}</Group>}
    </Group>
  );
}

export function KpiCard({ label, value, sub, color, hint }: { label: string; value: ReactNode; sub?: ReactNode; color?: string; hint?: string }) {
  return (
    <Paper withBorder p="md" radius="md">
      <Group gap={4} wrap="nowrap">
        <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
          {label}
        </Text>
        {hint && (
          <Tooltip label={hint} multiline w={260} withArrow>
            <IconInfoCircle size={14} color="var(--mantine-color-dimmed)" />
          </Tooltip>
        )}
      </Group>
      <Text fz={22} fw={700} mt={6} c={color} component="div" style={{ fontVariantNumeric: 'tabular-nums' }}>
        {value}
      </Text>
      {sub && (
        <Text size="xs" c="dimmed" mt={2} component="div">
          {sub}
        </Text>
      )}
    </Paper>
  );
}

export function SectionCard({
  title,
  children,
  actions,
  description,
  collapsed,
  onToggle,
}: {
  title: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
  description?: ReactNode;
  /** Si se pasa onToggle la tarjeta es colapsable. */
  collapsed?: boolean;
  onToggle?: () => void;
}) {
  const collapsible = !!onToggle;
  return (
    <Card withBorder radius="md" p="md">
      <Group justify="space-between" mb={collapsible && collapsed ? 0 : 'sm'} wrap="wrap">
        <div
          role={collapsible ? 'button' : undefined}
          tabIndex={collapsible ? 0 : undefined}
          aria-expanded={collapsible ? !collapsed : undefined}
          onClick={onToggle}
          onKeyDown={collapsible ? (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onToggle!()) : undefined}
          style={collapsible ? { cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, userSelect: 'none' } : undefined}
        >
          {collapsible && (collapsed ? <IconChevronRight size={18} /> : <IconChevronDown size={18} />)}
          <div>
          <Text fw={600} component="div">
            {title}
          </Text>
          {description && (
            <Text size="xs" c="dimmed" component="div">
              {description}
            </Text>
          )}
          </div>
        </div>
        {actions}
      </Group>
      {!(collapsible && collapsed) && children}
    </Card>
  );
}

export function Pnl({ value, currency, pct, size }: { value: number | null | undefined; currency?: string; pct?: boolean; size?: string }) {
  return (
    <Text span c={pnlColor(value)} size={size} style={{ fontVariantNumeric: 'tabular-nums' }}>
      {pct ? fmtPct(value, { sign: true }) : fmtMoney(value, currency ?? 'USD', { sign: true })}
    </Text>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <Text c="dimmed" ta="center" py="xl" size="sm">
      {children}
    </Text>
  );
}

export function Warn({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <Alert color="yellow" variant="light" icon={<IconAlertTriangle size={18} />} title={title} mb="md">
      {children}
    </Alert>
  );
}

/** Indicador de frescura de una cotización. */
export function QuoteAge({ quote, staleAfterMinutes }: { quote: Quote | null | undefined; staleAfterMinutes: number }) {
  if (!quote) return <Badge color="gray" variant="light" size="xs">sin cotización</Badge>;
  const stale = Date.now() - Date.parse(quote.fetchedAt) > staleAfterMinutes * 60_000;
  return (
    <Tooltip
      label={
        <Stack gap={0}>
          <span>Fuente: {quote.manual ? 'manual' : quote.provider}</span>
          <span>Obtenida: {fmtDateTime(quote.fetchedAt)}</span>
          {quote.marketTime && <span>Dato de mercado: {fmtDateTime(quote.marketTime)}</span>}
        </Stack>
      }
      withArrow
    >
      <Badge color={quote.manual ? 'grape' : stale ? 'orange' : 'gray'} variant="light" size="xs">
        {quote.manual ? 'manual' : stale ? 'desactualizada' : fromNow(quote.fetchedAt)}
      </Badge>
    </Tooltip>
  );
}

export function accountOptions(accounts: Account[], brokers: Broker[]): ComboboxItemGroup[] {
  return brokers
    .map((b) => ({ group: b.name, items: accounts.filter((a) => a.brokerId === b.id).map((a) => ({ value: a.id, label: `${a.name} (${a.baseCurrency})` })) }))
    .filter((g) => g.items.length > 0);
}

export function AccountSelect(props: Omit<SelectProps, 'data'> & { accounts: Account[]; brokers: Broker[] }) {
  const { accounts, brokers, ...rest } = props;
  const data = useMemo(() => accountOptions(accounts, brokers), [accounts, brokers]);
  return <Select label="Cuenta" placeholder="Seleccioná una cuenta" data={data} searchable nothingFoundMessage="Sin cuentas" {...rest} />;
}

export function CurrencyInput(props: { value: string; onChange: (v: string) => void; label?: string; required?: boolean; w?: number | string }) {
  return (
    <Autocomplete
      label={props.label ?? 'Moneda'}
      required={props.required}
      w={props.w}
      data={COMMON_CURRENCIES}
      value={props.value}
      onChange={(v) => props.onChange(v.toUpperCase().slice(0, 3))}
      maxLength={3}
    />
  );
}

export function TickerInput(props: { value: string; onChange: (v: string) => void; instruments: Instrument[]; label?: string; required?: boolean; onPick?: (i: Instrument) => void }) {
  const data = useMemo(() => props.instruments.map((i) => ({ value: i.ticker, label: `${i.ticker}` })), [props.instruments]);
  return (
    <Autocomplete
      label={props.label ?? 'Ticker'}
      required={props.required}
      placeholder="AAPL"
      data={data}
      value={props.value}
      onChange={(v) => {
        const t = v.toUpperCase();
        props.onChange(t);
        const inst = props.instruments.find((i) => i.ticker === t);
        if (inst) props.onPick?.(inst);
      }}
    />
  );
}

export function notifyError(e: unknown) {
  notifications.show({ color: 'red', title: 'No se pudo guardar', message: (e as Error)?.message ?? String(e), autoClose: 8000 });
}
export function notifyOk(message: string) {
  notifications.show({ color: 'teal', message, autoClose: 3000 });
}

export function confirmDelete(what: string, onConfirm: () => Promise<unknown> | void, extra?: ReactNode) {
  modals.openConfirmModal({
    title: 'Confirmar eliminación',
    children: (
      <Stack gap="xs">
        <Text size="sm">¿Eliminar {what}? Esta acción no se puede deshacer.</Text>
        {extra}
      </Stack>
    ),
    labels: { confirm: 'Eliminar', cancel: 'Cancelar' },
    confirmProps: { color: 'red' },
    onConfirm: async () => {
      try {
        await onConfirm();
        notifyOk('Eliminado');
      } catch (e) {
        notifyError(e);
      }
    },
  });
}

/** Total en moneda de reporte con aclaración de monedas faltantes. */
export function ReportingTotal({ value, currency, missingFx }: { value: number; currency: string; missingFx: string[] }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <span>{fmtMoney(value, currency)}</span>
      {missingFx.length > 0 && (
        <Tooltip label={`Excluye importes en ${missingFx.join(', ')} por falta de tipo de cambio`}>
          <IconAlertTriangle size={16} color="var(--mantine-color-yellow-6)" />
        </Tooltip>
      )}
    </span>
  );
}
