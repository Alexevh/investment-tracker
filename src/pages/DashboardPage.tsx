import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Anchor, Grid, Group, SegmentedControl, SimpleGrid, Stack, Text } from '@mantine/core';
import { useData } from '../app/DataContext';
import { useAccountFilter, useValuation } from '../hooks/useAppData';
import { allocationOf } from '../domain/valuation';
import { filterIncome, incomeItems, totalsInReporting } from '../domain/income';
import { currentPeriod, periodRange, periodShortLabel, periodStart, periodEnd, prevPeriod } from '../domain/dates';
import { KpiCard, PageHeader, ReportingTotal, SectionCard, Warn } from '../ui/components';
import { AllocationBars, ShareBar, StackedBars, ValueLine } from '../ui/charts';
import { MarketClock } from '../ui/MarketClock';
import { SentimentCard } from '../ui/SentimentCard';
import { fmtMoney, fmtPct, pnlColor } from '../ui/format';
import { describeRate } from '../domain/fx';
import { snapshotValueFor } from '../domain/snapshots';
import { PositionsByAccount } from './PositionsPage';

export function DashboardPage() {
  const data = useData();
  const filter = useAccountFilter(data);
  const v = useValuation(data, filter);
  const rc = data.settings.reportingCurrency;
  const [allocBy, setAllocBy] = useState<'account' | 'broker'>('account');

  const income = useMemo(() => {
    const items = filterIncome(incomeItems(data.ledger), { accountIds: filter });
    const cur = currentPeriod();
    const year = cur.slice(0, 4);
    const ytd = totalsInReporting(filterIncome(items, { from: `${year}-01-01`, to: `${year}-12-31` }), data.fx);
    const month = totalsInReporting(filterIncome(items, { from: periodStart(cur), to: periodEnd(cur) }), data.fx);
    let from = cur;
    for (let i = 0; i < 11; i++) from = prevPeriod(from);
    const monthly = periodRange(from, cur).map((p) => {
      const t = totalsInReporting(filterIncome(items, { from: periodStart(p), to: periodEnd(p) }), data.fx).totals;
      return { label: periodShortLabel(p), dividends: t.dividends, premiums: t.premiums };
    });
    const missing = [...new Set([...ytd.missingFx, ...month.missingFx])];
    return { ytd: ytd.totals, month: month.totals, monthly, missing };
  }, [data.ledger, data.fx, filter]);

  const history = useMemo(() => {
    const pts = data.snapshots
      .filter((s) => s.reportingCurrency === rc)
      .map((s) => ({ label: periodShortLabel(s.id), value: filter ? snapshotValueFor(s, filter) : s.totals.totalValue }));
    return pts;
  }, [data.snapshots, rc, filter]);

  if (!v) return null;
  const alloc = allocationOf(v);
  const t = v.totals;
  const missingFx = [...new Set([...v.missingFx, ...income.missing])];
  const openOptions = data.ledger.options.filter((o) => o.status === 'OPEN' && (!filter || filter.has(o.accountId)));

  if (data.accounts.length === 0) {
    return (
      <>
        <PageHeader title="Dashboard" />
        <Warn title="Bienvenido">
          Para empezar: <Anchor component={Link} to="/accounts">creá un broker y sus cuentas</Anchor>, luego <Anchor component={Link} to="/positions">registrá tus posiciones</Anchor> y{' '}
          <Anchor component={Link} to="/settings">configurá una API key de cotizaciones</Anchor> (Finnhub o Twelve Data, gratuitas). También podés importar un backup.
        </Warn>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Dashboard" description={filter ? 'Vista filtrada por broker/cuenta' : 'Vista consolidada de todas las cuentas'} />
      <MarketClock />
      <SentimentCard />
      {missingFx.length > 0 && <Warn>Faltan tipos de cambio para {missingFx.join(', ')}: esos importes no se incluyen en los totales en {rc}. Cargalos en Configuración.</Warn>}
      {v.missingQuotes.length > 0 && <Warn>Sin cotización para {v.missingQuotes.join(', ')}: se valúan al costo y no aportan ganancia no realizada.</Warn>}

      <SimpleGrid cols={{ base: 2, md: 3, xl: 5 }} mb="md">
        <KpiCard label="Valor total del portfolio" value={<ReportingTotal value={t.totalValue} currency={rc} missingFx={v.missingFx} />} sub="Posiciones + Cash" />
        <KpiCard label="Valor de las posiciones" value={fmtMoney(t.positionsValue, rc)} sub={`${v.positions.length} ${v.positions.length === 1 ? 'posición' : 'posiciones'}`} />
        <KpiCard label="Capital invertido" value={fmtMoney(t.invested, rc)} hint="Costo (precio medio × cantidad + comisiones) de las posiciones abiertas." />
        <KpiCard label="Cash disponible" value={fmtMoney(t.cash, rc)} color={t.cash < 0 ? 'red.7' : undefined} />
        <KpiCard
          label="G/P no realizada"
          value={fmtMoney(t.unrealizedPnl, rc, { sign: true })}
          color={pnlColor(t.unrealizedPnl)}
          sub={<Text span size="xs" c={pnlColor(t.unrealizedPct)}>{fmtPct(t.unrealizedPct, { sign: true })} sobre el costo</Text>}
          hint="Valor de mercado − costo, solo de posiciones con cotización. No incluye dividendos ni primas."
        />
        <KpiCard label="G/P realizada (ventas)" value={fmtMoney(t.realizedPnl, rc, { sign: true })} color={pnlColor(t.realizedPnl)} hint="Resultado de ventas de acciones a costo promedio. No incluye dividendos ni primas." />
        <KpiCard label={`Dividendos ${new Date().getFullYear()}`} value={fmtMoney(income.ytd.dividends, rc)} sub="Netos de retenciones" />
        <KpiCard
          label={`Primas cobradas ${new Date().getFullYear()}`}
          value={fmtMoney(income.ytd.premiums, rc)}
          sub={`Recompras/comisiones: ${fmtMoney(income.ytd.buybacks, rc)}`}
          hint="Prima cobrada al abrir. No es beneficio definitivo mientras la opción siga abierta."
        />
        <KpiCard label="Flujo de caja del mes" value={fmtMoney(income.month.net, rc, { sign: true })} color={pnlColor(income.month.net)} sub={`Div. ${fmtMoney(income.month.dividends, rc)} · Primas ${fmtMoney(income.month.premiums, rc)}`} />
        <KpiCard label="Opciones abiertas" value={openOptions.length} sub={<Anchor component={Link} to="/options" size="xs">Ver opciones</Anchor>} />
      </SimpleGrid>

      <Group justify="space-between" mb="xs">
        <Text fw={600}>Posiciones por cuenta</Text>
        <Anchor component={Link} to="/positions" size="sm">Gestionar posiciones</Anchor>
      </Group>
      <Stack mb="md">
        <PositionsByAccount valuation={v} rc={rc} stale={data.settings.staleAfterMinutes} compact />
      </Stack>

      <Grid mb="md">
        <Grid.Col span={{ base: 12, lg: 7 }}>
          <SectionCard title="Evolución del valor del portfolio" description={`Cierre de cada mes (snapshots) en ${rc}${filter ? ', filtrado' : ''}`}>
            <ValueLine data={history} currency={rc} />
          </SectionCard>
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 5 }}>
          <SectionCard title="Ingresos mensuales" description={`Dividendos y primas, últimos 12 meses (${rc}, tipo de cambio actual)`}>
            <StackedBars
              data={income.monthly}
              series={[
                { key: 'dividends', label: 'Dividendos' },
                { key: 'premiums', label: 'Primas' },
              ]}
              currency={rc}
            />
          </SectionCard>
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 6 }}>
          <SectionCard title="Distribución por empresa" description="Peso sobre el valor de las posiciones">
            <AllocationBars slices={alloc.byTicker} currency={rc} />
          </SectionCard>
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 6 }}>
          <Stack>
            <SectionCard
              title={allocBy === 'account' ? 'Distribución por cuenta' : 'Distribución por broker'}
              description="Posiciones + cash"
              actions={<SegmentedControl size="xs" value={allocBy} onChange={(x) => setAllocBy(x as 'account' | 'broker')} data={[{ value: 'account', label: 'Cuenta' }, { value: 'broker', label: 'Broker' }]} />}
            >
              <AllocationBars slices={allocBy === 'account' ? alloc.byAccount : alloc.byBroker} currency={rc} top={8} />
            </SectionCard>
            <SectionCard title="Cash vs acciones">
              <ShareBar slices={alloc.cashVsInvested} currency={rc} />
            </SectionCard>
          </Stack>
        </Grid.Col>
      </Grid>

      {Object.keys(data.fx.rates).length > 0 && (
        <Group mt="xs" gap="lg">
          {Object.keys(data.fx.rates).map((c) => (
            <Text key={c} size="xs" c="dimmed">
              {describeRate(c, data.fx)}
            </Text>
          ))}
        </Group>
      )}
    </>
  );
}
