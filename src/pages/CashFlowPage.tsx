import { useMemo, useState } from 'react';
import { Chip, Grid, Group, MultiSelect, NumberInput, Progress, SegmentedControl, Select, SimpleGrid, Stack, Table, Text } from '@mantine/core';
import { useData } from '../app/DataContext';
import { useAccountFilter } from '../hooks/useAppData';
import { filterIncome, incomeItems, monthlyByCurrency, totalsByCurrency, totalsInReporting, type IncomeItem, type IncomeKind } from '../domain/income';
import { saveSettings } from '../db/repositories';
import { incomeGoalFor, incomeGoalProgress } from '../domain/incomeGoal';
import { D, toNum } from '../domain/money';
import { describeRate } from '../domain/fx';
import { currentPeriod, monthNameEs, parsePeriod, periodEnd, periodLabel, periodRange, periodShortLabel, periodStart, todayISO } from '../domain/dates';
import type { IncomeTotals } from '../domain/types';
import { KpiCard, PageHeader, SectionCard, Warn, accountOptions } from '../ui/components';
import { ShareBar, StackedBars } from '../ui/charts';
import { fmtDate, fmtMoney, pnlColor } from '../ui/format';
import { toSlices } from '../domain/valuation';

type Mode = 'reporting' | 'original';

function IncomeTable({ rows, currency, totalLabel }: { rows: { label: string; t: IncomeTotals }[]; currency: string; totalLabel?: string }) {
  const total = rows.reduce(
    (acc, r) => ({
      dividends: toNum(D(acc.dividends).plus(r.t.dividends)),
      premiums: toNum(D(acc.premiums).plus(r.t.premiums)),
      buybacks: toNum(D(acc.buybacks).plus(r.t.buybacks)),
      net: toNum(D(acc.net).plus(r.t.net)),
    }),
    { dividends: 0, premiums: 0, buybacks: 0, net: 0 } as IncomeTotals,
  );
  const cell = (v: number, neg = false) => <Table.Td ta="right">{fmtMoney(neg && v !== 0 ? -v : v, currency)}</Table.Td>;
  return (
    <Table striped highlightOnHover fz="sm" style={{ fontVariantNumeric: 'tabular-nums' }}>
      <Table.Thead>
        <Table.Tr>
          <Table.Th>Período</Table.Th>
          <Table.Th ta="right">Dividendos</Table.Th>
          <Table.Th ta="right">Primas opciones</Table.Th>
          <Table.Th ta="right">Recompras y comisiones</Table.Th>
          <Table.Th ta="right">Total</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {rows.map((r) => (
          <Table.Tr key={r.label}>
            <Table.Td>{r.label}</Table.Td>
            {cell(r.t.dividends)}
            {cell(r.t.premiums)}
            {cell(r.t.buybacks, true)}
            <Table.Td ta="right" fw={600} c={pnlColor(r.t.net)}>
              {fmtMoney(r.t.net, currency)}
            </Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
      <Table.Tfoot>
        <Table.Tr fw={700}>
          <Table.Td>{totalLabel ?? 'Total'}</Table.Td>
          {cell(total.dividends)}
          {cell(total.premiums)}
          {cell(total.buybacks, true)}
          <Table.Td ta="right">{fmtMoney(total.net, currency)}</Table.Td>
        </Table.Tr>
      </Table.Tfoot>
    </Table>
  );
}

/** Meta del año: siempre sobre todas las cuentas, sin importar los filtros. */
function IncomeGoalCard({ year, items }: { year: number; items: IncomeItem[] }) {
  const { settings, fx } = useData();
  const rc = settings.reportingCurrency;
  const goal = incomeGoalFor(settings.incomeGoals, year);
  const [draft, setDraft] = useState<number | string>(goal?.amount ?? '');
  const { net, target, metOn } = incomeGoalProgress(items, settings.incomeGoals, year, fx, todayISO());
  const currency = goal?.currency ?? rc;
  const save = () => {
    const amount = Math.max(0, Number(draft) || 0);
    if (amount !== (goal?.amount ?? 0)) void saveSettings({ incomeGoals: { ...settings.incomeGoals, [year]: { amount, currency } } });
  };
  const percent = target ? Math.max(0, Math.floor(toNum(D(net).div(target).times(100)))) : 0;
  return (
    <SectionCard title={`Meta de ingresos ${year}`} description="Dividendos y primas, netos de recompras y comisiones. Todas las cuentas, sin filtros.">
      <Grid align="flex-end">
        <Grid.Col span={{ base: 12, sm: 4 }}>
          <NumberInput label={`Meta del año (${currency})`} placeholder="Sin meta" min={0} decimalScale={2} thousandSeparator="." decimalSeparator="," value={draft} onChange={setDraft} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && save()} />
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 8 }}>
          {goal && target === null ? (
            <Warn>Sin tipo de cambio para {goal.currency}: no se puede medir el avance.</Warn>
          ) : target ? (
            <>
              <Group justify="space-between" mb={6}>
                <Text size="sm">
                  {fmtMoney(net, rc)} de {fmtMoney(target, rc)}
                </Text>
                <Text size="sm" fw={600} c={metOn ? 'teal' : undefined}>
                  {metOn ? `Cumplida el ${fmtDate(metOn)}` : `${percent} %`}
                </Text>
              </Group>
              <Progress value={Math.min(100, percent)} color={metOn ? 'teal' : undefined} aria-label={`Avance de la meta de ingresos ${year}`} />
            </>
          ) : (
            <Text size="sm" c="dimmed">
              Definí cuánto querés cobrar en el año. Los años siguientes parten de la misma meta, y cada enero el avance empieza de cero.
            </Text>
          )}
        </Grid.Col>
      </Grid>
    </SectionCard>
  );
}

export function CashFlowPage() {
  const data = useData();
  const globalFilter = useAccountFilter(data);
  const rc = data.settings.reportingCurrency;
  const cur = currentPeriod();
  const [year, setYear] = useState<string>(cur.slice(0, 4));
  const [mode, setMode] = useState<Mode>('reporting');
  const [tickers, setTickers] = useState<string[]>([]);
  const [accounts, setAccounts] = useState<string[]>([]);
  const [kinds, setKinds] = useState<string[]>(['DIVIDEND', 'PREMIUM', 'OPTION_COST']);

  const all = useMemo(() => incomeItems(data.ledger), [data.ledger]);
  const years = [...new Set([cur.slice(0, 4), ...all.map((i) => String(i.year))])].sort().reverse();
  const tickerOptions = [...new Set(all.map((i) => i.ticker))].sort();

  const items: IncomeItem[] = useMemo(() => {
    const acc = accounts.length ? new Set(accounts) : globalFilter;
    return filterIncome(all, {
      accountIds: acc && globalFilter && accounts.length ? new Set([...acc].filter((a) => globalFilter.has(a))) : acc,
      tickers: tickers.length ? new Set(tickers) : null,
      kinds: new Set(kinds as IncomeKind[]),
    });
  }, [all, accounts, tickers, kinds, globalFilter]);

  const view = useMemo(() => {
    const inYear = year === 'all' ? items : filterIncome(items, { from: `${year}-01-01`, to: `${year}-12-31` });
    const periods =
      year === 'all'
        ? inYear.length
          ? periodRange(inYear[0].period, inYear[inYear.length - 1].period)
          : []
        : periodRange(`${year}-01`, year === cur.slice(0, 4) ? cur : `${year}-12`);
    const monthRows = periods.map((p) => ({
      period: p,
      label: year === 'all' ? periodLabel(p) : monthNameEs(parsePeriod(p).month),
      t: totalsInReporting(filterIncome(inYear, { from: periodStart(p), to: periodEnd(p) }), data.fx).totals,
    }));
    const yearTotals = totalsInReporting(inYear, data.fx);
    const monthsCount = Math.max(1, periods.length);
    const avg = toNum(D(yearTotals.totals.net).div(monthsCount));
    const byCurMonthly = monthlyByCurrency(inYear);
    const currencies = [...new Set(inYear.map((i) => i.currency))].sort();
    const yearsRows = [...new Set(items.map((i) => i.year))].sort().map((y) => ({ label: String(y), t: totalsInReporting(filterIncome(items, { from: `${y}-01-01`, to: `${y}-12-31` }), data.fx).totals }));
    const missingFx = [...new Set([...yearTotals.missingFx, ...totalsInReporting(items, data.fx).missingFx])];
    return { inYear, periods, monthRows, yearTotals: yearTotals.totals, avg, monthsCount, byCurMonthly, currencies, yearsRows, missingFx, byCurrencyYear: totalsByCurrency(inYear) };
  }, [items, year, data.fx, cur]);

  const split = toSlices([
    { key: 'div', label: 'Dividendos', value: view.yearTotals.dividends },
    { key: 'opt', label: 'Opciones (primas netas)', value: Math.max(0, toNum(D(view.yearTotals.premiums).minus(view.yearTotals.buybacks))) },
  ], false);

  return (
    <>
      <PageHeader title="Cash Flow" description="Ingresos generados por las inversiones: dividendos netos y primas de opciones, agrupados por mes y año." />
      <Stack mb="md">
        <IncomeGoalCard key={year} year={Number(year === 'all' ? cur.slice(0, 4) : year)} items={all} />
      </Stack>
      <SectionCard title="Filtros">
        <Grid align="flex-end">
          <Grid.Col span={{ base: 12, sm: 2 }}>
            <Select label="Año" data={[...years.map((y) => ({ value: y, label: y })), { value: 'all', label: 'Todo el historial' }]} value={year} onChange={(v) => setYear(v ?? cur.slice(0, 4))} />
          </Grid.Col>
          <Grid.Col span={{ base: 12, sm: 3 }}>
            <MultiSelect label="Empresas" placeholder="Todas" data={tickerOptions} value={tickers} onChange={setTickers} searchable clearable />
          </Grid.Col>
          <Grid.Col span={{ base: 12, sm: 3 }}>
            <MultiSelect label="Cuentas" placeholder={globalFilter ? 'Según filtro global' : 'Todas'} data={accountOptions(data.accounts, data.brokers)} value={accounts} onChange={setAccounts} clearable />
          </Grid.Col>
          <Grid.Col span={{ base: 12, sm: 4 }}>
            <Text size="sm" fw={500} mb={4}>
              Tipo de ingreso
            </Text>
            <Chip.Group multiple value={kinds} onChange={setKinds}>
              <Group gap={6}>
                <Chip size="xs" value="DIVIDEND">Dividendos</Chip>
                <Chip size="xs" value="PREMIUM">Primas</Chip>
                <Chip size="xs" value="OPTION_COST">Recompras/comisiones</Chip>
              </Group>
            </Chip.Group>
          </Grid.Col>
        </Grid>
      </SectionCard>

      <Group justify="space-between" my="md">
        <SegmentedControl
          value={mode}
          onChange={(v) => setMode(v as Mode)}
          data={[
            { value: 'reporting', label: `Consolidado en ${rc}` },
            { value: 'original', label: 'Por moneda original' },
          ]}
        />
        {mode === 'reporting' && view.currencies.some((c) => c !== rc) && (
          <Text size="xs" c="dimmed">
            Conversión con tipo de cambio actual: {view.currencies.filter((c) => c !== rc).map((c) => describeRate(c, data.fx)).join(' · ')}
          </Text>
        )}
      </Group>
      {mode === 'reporting' && view.missingFx.length > 0 && <Warn>Sin tipo de cambio para {view.missingFx.join(', ')}: esos importes no se incluyen en el consolidado. Usá la vista por moneda original.</Warn>}

      {mode === 'reporting' ? (
        <Stack>
          <SimpleGrid cols={{ base: 2, md: 4 }}>
            <KpiCard label={year === 'all' ? 'Ingresos totales' : `Ingresos ${year}`} value={fmtMoney(view.yearTotals.net, rc)} color={pnlColor(view.yearTotals.net)} sub="Netos de recompras y comisiones" />
            <KpiCard label="Promedio mensual" value={fmtMoney(view.avg, rc)} sub={`Sobre ${view.monthsCount} meses`} />
            <KpiCard label="Dividendos" value={fmtMoney(view.yearTotals.dividends, rc)} />
            <KpiCard label="Primas cobradas" value={fmtMoney(view.yearTotals.premiums, rc)} sub={`Recompras/comisiones: ${fmtMoney(view.yearTotals.buybacks, rc)}`} />
          </SimpleGrid>
          <Grid>
            <Grid.Col span={{ base: 12, lg: 8 }}>
              <SectionCard title="Evolución mensual" description={`Dividendos y primas brutas por mes (${rc})`}>
                <StackedBars
                  data={view.monthRows.map((m) => ({ label: year === 'all' ? periodShortLabel(m.period) : m.label.slice(0, 3), dividends: m.t.dividends, premiums: m.t.premiums }))}
                  series={[
                    { key: 'dividends', label: 'Dividendos' },
                    { key: 'premiums', label: 'Primas' },
                  ]}
                  currency={rc}
                />
              </SectionCard>
            </Grid.Col>
            <Grid.Col span={{ base: 12, lg: 4 }}>
              <SectionCard title="Distribución" description="Dividendos vs opciones (primas − recompras/comisiones)">
                <ShareBar slices={split} currency={rc} />
              </SectionCard>
            </Grid.Col>
          </Grid>
          <SectionCard title="Ingresos mensuales">
            <IncomeTable rows={view.monthRows} currency={rc} />
          </SectionCard>
          <SectionCard title="Ingresos anuales">
            <IncomeTable rows={view.yearsRows} currency={rc} />
          </SectionCard>
        </Stack>
      ) : (
        <Stack>
          {view.currencies.length === 0 && (
            <Text c="dimmed" ta="center" py="xl">
              Sin ingresos en el período
            </Text>
          )}
          {view.currencies.map((c) => (
            <SectionCard key={c} title={`Ingresos en ${c}`} description="Importes en moneda original, sin conversión">
              <IncomeTable
                currency={c}
                rows={view.periods.map((p) => ({ label: year === 'all' ? periodLabel(p) : monthNameEs(parsePeriod(p).month), t: view.byCurMonthly.get(p)?.[c] ?? { dividends: 0, premiums: 0, buybacks: 0, net: 0 } }))}
              />
            </SectionCard>
          ))}
        </Stack>
      )}
    </>
  );
}
