import { Anchor, Badge, Group, NumberInput, Stack, Switch, Table, Text } from '@mantine/core';
import { evaluatePillars, pillarScore, type PillarStatus } from '../domain/pillars';
import { CASES, scenarioValue, setAssumption, setSeparateMultiples, usesSeparateMultiples, type CaseId } from '../domain/scenarios';
import type { QualityData, ScenarioCase, ScenarioInputs } from '../domain/types';
import { Pnl } from '../ui/components';
import { fmtPct, fmtPrice } from '../ui/format';

const PILLAR_BADGE: Record<PillarStatus, { label: string; color: string }> = {
  PASS: { label: 'Cumple', color: 'teal' },
  FAIL: { label: 'No cumple', color: 'orange' },
  NO_DATA: { label: 'Sin datos', color: 'gray' },
};

export function PillarsSection({ quality, price, currency }: { quality: QualityData; price?: number; currency: { quote?: string; statements?: string } }) {
  const pillars = evaluatePillars(quality, price, currency);
  const { passed, known } = pillarScore(pillars);
  return (
    <Stack gap="xs">
      <Group gap="xs">
        <Text fw={600}>8 pilares</Text>
        <Badge color={known ? 'blue' : 'gray'} variant="light" size="sm">
          {known ? `Cumple ${passed} de ${known}${known < pillars.length ? ` · ${pillars.length - known} sin datos` : ''}` : 'Sin datos'}
        </Badge>
      </Group>
      <Text size="xs" c="dimmed">
        Filtro rápido de Everything Money: no hace falta cumplir los 8 ni alcanza con cumplirlos. Es exigente con empresas de alto crecimiento y no sirve bien para bancos. Se completa al traer los estados contables.
      </Text>
      <Table withTableBorder verticalSpacing="xs">
        <Table.Tbody>
          {pillars.map((p) => (
            <Table.Tr key={p.id}>
              <Table.Td>
                <Text size="sm" fw={600}>{p.name}</Text>
                <Text size="xs" c="dimmed">{p.rule}</Text>
              </Table.Td>
              <Table.Td>
                <Badge color={PILLAR_BADGE[p.status].color} variant="light" size="sm">
                  {PILLAR_BADGE[p.status].label}
                </Badge>
              </Table.Td>
              <Table.Td>
                <Text size="xs">{p.detail}</Text>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Stack>
  );
}

const CASE_LABEL: Record<CaseId, string> = { low: 'Bajo', mid: 'Medio', high: 'Alto' };
type History = [keyof QualityData, keyof QualityData, keyof QualityData];
const HISTORY: Partial<Record<keyof ScenarioCase, History>> = {
  growthPct: ['revenueGrowth1y', 'revenueGrowth5y', 'revenueGrowth10y'],
  netMarginPct: ['profitMarginTtm', 'profitMargin5y', 'profitMargin10y'],
  fcfMarginPct: ['fcfMarginTtm', 'fcfMargin5y', 'fcfMargin10y'],
};
const ROIC_HISTORY: History = ['roicTtm', 'roic5y', 'roic10y'];

function HistoryCells({ quality, keys }: { quality: QualityData; keys?: History }) {
  if (!keys) return <Table.Td colSpan={3} />;
  return keys.map((k) => (
    <Table.Td key={k} ta="right" c="dimmed" style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
      {fmtPct(quality[k], { dp: 1 })}
    </Table.Td>
  ));
}

const ROWS: { key: keyof ScenarioCase; label: string; suffix: string }[] = [
  { key: 'growthPct', label: 'Crecimiento de ingresos', suffix: ' %' },
  { key: 'netMarginPct', label: 'Margen neto', suffix: ' %' },
  { key: 'fcfMarginPct', label: 'Margen de FCF', suffix: ' %' },
  { key: 'pe', label: 'P/E de salida', suffix: '×' },
  { key: 'pfcf', label: 'P/FCF de salida', suffix: '×' },
];

export function ScenarioSection({ quality, rps, scenario, custom, onChange, onReset, price, currency }: { quality: QualityData; rps: number | null; scenario: ScenarioInputs; custom: boolean; onChange: (s: ScenarioInputs) => void; onReset: () => void; price?: number; currency?: string }) {
  const results = CASES.map((c) => ({ c, r: scenarioValue(rps, scenario[c], scenario.years, scenario.returnPct, price) }));
  const separate = usesSeparateMultiples(scenario);
  const rows = separate ? ROWS : ROWS.filter((r) => r.key !== 'pfcf').map((r) => (r.key === 'pe' ? { ...r, label: 'Múltiplo de salida (P/E y P/FCF)' } : r));
  const set = (v: number | string, apply: (n: number) => ScenarioInputs) => {
    if (v !== '' && Number.isFinite(Number(v))) onChange(apply(Number(v)));
  };
  return (
    <Stack gap="xs">
      <Group justify="space-between">
        <Text fw={600}>Valor por escenarios</Text>
        {custom && (
          <Anchor size="xs" component="button" onClick={onReset}>
            Volver a los valores sugeridos
          </Anchor>
        )}
      </Group>
      <Text size="xs" c="dimmed">
        Precio máximo a pagar hoy para obtener el retorno deseado. Por FCF: la caja generada cada año más la venta final al múltiplo de salida, a valor de hoy. Por ganancias: solo la venta final, porque parte de la ganancia se reinvierte para crecer; es más conservador. No contempla la deuda ni la caja actuales, ni cambios en la cantidad de acciones, y no modifica el precio objetivo. Los valores sugeridos salen de la historia: ajustalos.
      </Text>
      {rps === null ? (
        <Text size="sm" c="dimmed">Faltan los ingresos por acción: traé los estados contables.</Text>
      ) : (
        <>
          <Group gap="sm">
            <NumberInput size="xs" w={140} label="Retorno deseado anual" value={scenario.returnPct} onChange={(v) => set(v, (n) => ({ ...scenario, returnPct: n }))} min={0} max={50} decimalScale={1} decimalSeparator="," suffix=" %" />
            <NumberInput size="xs" w={140} label="Años de proyección" value={scenario.years} onChange={(v) => set(v, (n) => ({ ...scenario, years: n }))} min={1} max={20} clampBehavior="strict" allowDecimal={false} />
            <Switch size="xs" label="Múltiplos separados" checked={separate} onChange={(e) => onChange(setSeparateMultiples(scenario, e.currentTarget.checked))} />
            <Text size="xs" c="dimmed">Ingresos por acción: {fmtPrice(rps, currency)}</Text>
          </Group>
          <Table.ScrollContainer minWidth={660}>
            <Table withTableBorder verticalSpacing={6}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th />
                  <Table.Th colSpan={3} ta="center">Histórico</Table.Th>
                  <Table.Th colSpan={3} ta="center">Tus supuestos</Table.Th>
                </Table.Tr>
                <Table.Tr>
                  <Table.Th />
                  <Table.Th ta="right">1 año</Table.Th>
                  <Table.Th ta="right">5 años</Table.Th>
                  <Table.Th ta="right">10 años</Table.Th>
                  {CASES.map((c) => (
                    <Table.Th key={c}>{CASE_LABEL[c]}</Table.Th>
                  ))}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                <Table.Tr>
                  <Table.Td>ROIC</Table.Td>
                  <HistoryCells quality={quality} keys={ROIC_HISTORY} />
                  <Table.Td colSpan={3} />
                </Table.Tr>
                {rows.map((row) => (
                  <Table.Tr key={row.key}>
                    <Table.Td>{row.label}</Table.Td>
                    <HistoryCells quality={quality} keys={HISTORY[row.key]} />
                    {CASES.map((c) => (
                      <Table.Td key={c}>
                        <NumberInput
                          size="xs"
                          aria-label={`${row.label}, escenario ${CASE_LABEL[c].toLowerCase()}`}
                          value={scenario[c][row.key]}
                          onChange={(v) => set(v, (n) => setAssumption(scenario, c, row.key, n))}
                          hideControls
                          decimalScale={1}
                          decimalSeparator=","
                          suffix={row.suffix}
                        />
                      </Table.Td>
                    ))}
                  </Table.Tr>
                ))}
                {(['byEarnings', 'byFcf'] as const).map((k) => (
                  <Table.Tr key={k}>
                    <Table.Td colSpan={4}>{k === 'byEarnings' ? 'Valor por ganancias' : 'Valor por FCF'}</Table.Td>
                    {results.map(({ c, r }) => (
                      <Table.Td key={c}>
                        {r[k] === null ? '—' : fmtPrice(r[k], currency)}
                        {k === 'byFcf' && r.fcfFlows !== null && (
                          <Text size="xs" c="dimmed">Flujos {fmtPrice(r.fcfFlows, currency)} + venta {fmtPrice(r.fcfExit, currency)}</Text>
                        )}
                      </Table.Td>
                    ))}
                  </Table.Tr>
                ))}
                <Table.Tr>
                  <Table.Td colSpan={4} fw={600}>Valor promedio</Table.Td>
                  {results.map(({ c, r }) => (
                    <Table.Td key={c}>
                      <Text fw={700}>{r.value === null ? '—' : fmtPrice(r.value, currency)}</Text>
                      {r.upsidePct !== null && <Text size="xs" component="div">vs. precio: <Pnl value={r.upsidePct} pct /></Text>}
                    </Table.Td>
                  ))}
                </Table.Tr>
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        </>
      )}
    </Stack>
  );
}
