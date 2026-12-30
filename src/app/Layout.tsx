import { Suspense, useMemo } from 'react';
import { NavLink as RouterLink, Outlet, useLocation } from 'react-router-dom';
import { ActionIcon, Anchor, AppShell, Badge, Burger, Center, Group, Loader, NavLink, Select, Text, Tooltip, useMantineColorScheme, useComputedColorScheme } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import {
  IconBuildingBank,
  IconCalendarStats,
  IconCash,
  IconChartPie,
  IconCoins,
  IconEye,
  IconHistory,
  IconLayoutDashboard,
  IconMoon,
  IconRefresh,
  IconSettings,
  IconSun,
  IconTrendingUp,
} from '@tabler/icons-react';
import { useData } from './DataContext';
import { BackgroundTasks } from './BackgroundTasks';
import { useUiStore } from '../store/uiStore';
import { useQuoteStatus } from '../store/quoteStore';
import { trackedTickers, neededCurrencies, useValuation } from '../hooks/useAppData';
import { refreshQuotes } from '../services/quotes/quoteService';
import { refreshFx } from '../services/fx/fxService';
import { evaluateWatch } from '../domain/watchlist';
import { fromNow } from '../ui/format';

const NAV = [
  { to: '/', label: 'Dashboard', icon: IconLayoutDashboard },
  { to: '/positions', label: 'Posiciones', icon: IconChartPie },
  { to: '/accounts', label: 'Cuentas y Cash', icon: IconBuildingBank },
  { to: '/options', label: 'Opciones', icon: IconTrendingUp },
  { to: '/dividends', label: 'Dividendos', icon: IconCoins },
  { to: '/cashflow', label: 'Cash Flow', icon: IconCash },
  { to: '/watchlist', label: 'Watchlist', icon: IconEye },
  { to: '/history', label: 'Histórico', icon: IconHistory },
  { to: '/settings', label: 'Configuración y backup', icon: IconSettings },
];

function GlobalFilter() {
  const data = useData();
  const { brokerId, accountId, setFilter } = useUiStore();
  const accounts = data.accounts.filter((a) => !brokerId || a.brokerId === brokerId);
  return (
    <Group gap="xs" wrap="nowrap">
      <Select
        size="xs"
        w={170}
        placeholder="Todos los brokers"
        clearable
        data={data.brokers.map((b) => ({ value: b.id, label: b.name }))}
        value={brokerId}
        onChange={(v) => setFilter({ brokerId: v, accountId: null })}
        aria-label="Filtrar por broker"
      />
      <Select
        size="xs"
        w={170}
        placeholder="Todas las cuentas"
        clearable
        data={accounts.map((a) => ({ value: a.id, label: a.name }))}
        value={accountId}
        onChange={(v) => setFilter({ accountId: v })}
        aria-label="Filtrar por cuenta"
      />
    </Group>
  );
}

function QuoteStatus() {
  const data = useData();
  const valuation = useValuation(data, null);
  const { refreshing, progress, lastRunAt, errors } = useQuoteStatus();
  const nErr = Object.keys(errors).length;
  const noKeys = !data.settings.providers.some((p) => p.enabled && p.apiKey.trim());
  const lastQuote = useMemo(() => [...data.quotes.values()].map((q) => q.fetchedAt).sort().at(-1), [data.quotes]);

  const onRefresh = async () => {
    if (!valuation) return;
    const [r] = await Promise.all([refreshQuotes(trackedTickers(data, valuation), { force: true }), refreshFx(data.settings.reportingCurrency, neededCurrencies(data), true)]);
    if (r.noProvider) notifications.show({ color: 'yellow', title: 'Sin proveedor de cotizaciones', message: 'Configurá una API key en Configuración.' });
    else if (r.failed.length) notifications.show({ color: 'orange', title: 'Cotizaciones incompletas', message: r.failed.map((f) => `${f.ticker}: ${f.message}`).join('\n') });
    else notifications.show({ color: 'teal', message: `${r.updated.length} cotizaciones actualizadas` });
  };

  return (
    <Group gap="xs" wrap="nowrap">
      {noKeys ? (
        <Badge color="yellow" variant="light" component={RouterLink} to="/settings" style={{ cursor: 'pointer' }}>
          Configurar API de cotizaciones
        </Badge>
      ) : (
        <Tooltip label={nErr ? Object.values(errors).map((e) => `${e.ticker}: ${e.message}`).join(' · ') : `Última ejecución: ${fromNow(lastRunAt)}`} multiline w={320}>
          <Text size="xs" c={nErr ? 'orange' : 'dimmed'} visibleFrom="md">
            {refreshing && progress ? `Actualizando ${progress.done}/${progress.total}…` : `Cotizaciones: ${fromNow(lastQuote)}`}
            {nErr ? ` · ${nErr} con error` : ''}
          </Text>
        </Tooltip>
      )}
      <Tooltip label="Actualizar cotizaciones ahora">
        <ActionIcon variant="default" onClick={onRefresh} loading={refreshing} aria-label="Actualizar cotizaciones">
          <IconRefresh size={16} />
        </ActionIcon>
      </Tooltip>
    </Group>
  );
}

export function Layout() {
  const [opened, { toggle, close }] = useDisclosure();
  const { setColorScheme } = useMantineColorScheme();
  const scheme = useComputedColorScheme('light');
  const location = useLocation();
  const data = useData();
  const alerts = data.watchlist.filter((w) => evaluateWatch(w, data.quotes.get(w.ticker)?.price).state === 'TRIGGERED').length;
  const optionsToUpdate = data.ledger.options.filter((o) => o.status === 'OPEN' && o.expirationDate < new Date().toISOString().slice(0, 10)).length;

  return (
    <AppShell header={{ height: 56 }} navbar={{ width: 230, breakpoint: 'sm', collapsed: { mobile: !opened } }} padding="lg">
      <BackgroundTasks />
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between" wrap="nowrap">
          <Group gap="sm" wrap="nowrap">
            <Burger opened={opened} onClick={toggle} hiddenFrom="sm" size="sm" />
            <IconCalendarStats size={22} color="var(--mantine-color-blue-6)" />
            <Text fw={700} visibleFrom="xs">
              Portfolio Tracker
            </Text>
          </Group>
          <Group gap="md" wrap="nowrap">
            <GlobalFilter />
            <QuoteStatus />
            <Tooltip label={scheme === 'dark' ? 'Modo claro' : 'Modo oscuro'}>
              <ActionIcon variant="default" onClick={() => setColorScheme(scheme === 'dark' ? 'light' : 'dark')} aria-label="Cambiar tema">
                {scheme === 'dark' ? <IconSun size={16} /> : <IconMoon size={16} />}
              </ActionIcon>
            </Tooltip>
          </Group>
        </Group>
      </AppShell.Header>
      <AppShell.Navbar p="xs">
        {NAV.map((n) => (
          <NavLink
            key={n.to}
            component={RouterLink}
            to={n.to}
            label={n.label}
            leftSection={<n.icon size={18} stroke={1.6} />}
            active={n.to === '/' ? location.pathname === '/' : location.pathname.startsWith(n.to)}
            onClick={close}
            rightSection={
              n.to === '/watchlist' && alerts ? (
                <Badge size="xs" color="orange" circle>
                  {alerts}
                </Badge>
              ) : n.to === '/options' && optionsToUpdate ? (
                <Badge size="xs" color="yellow" circle>
                  {optionsToUpdate}
                </Badge>
              ) : null
            }
            styles={{ root: { borderRadius: 6 } }}
          />
        ))}
        <Text size="xs" c="dimmed" mt="auto" p="xs">
          Datos guardados solo en este navegador. Hacé backups periódicos.
        </Text>
      </AppShell.Navbar>
      <AppShell.Main>
        <Suspense
          fallback={
            <Center h="40vh">
              <Loader size="sm" />
            </Center>
          }
        >
          <Outlet />
        </Suspense>
        <Text component="footer" size="xs" c="dimmed" mt="xl" pt="sm" style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}>
          Solo para control y registro personal. No es una herramienta de inversión; las estimaciones pueden fallar.{' '}
          <span lang="en">For personal tracking and record-keeping only. Not an investment tool; estimates may be wrong.</span>{' '}
          <Anchor component={RouterLink} to="/disclaimer" size="xs">
            Aviso legal / Legal disclaimer
          </Anchor>
        </Text>
      </AppShell.Main>
    </AppShell>
  );
}

