import { useEffect, useMemo, useState } from 'react';
import { Accordion, Alert, Anchor, Badge, Button, Group, Loader, Modal, NumberInput, SimpleGrid, Stack, Table, Text, Tooltip } from '@mantine/core';
import { IconRefresh } from '@tabler/icons-react';
import { useData } from '../app/DataContext';
import { saveFundamentalOverrides, saveSettings, saveWatchItem } from '../db/repositories';
import { analyzeIntrinsic, effectiveFundamentals, VERDICT_COLOR, VERDICT_LABEL, type IntrinsicAnalysis } from '../domain/intrinsic';
import { DEFAULT_VALUATION, type FundamentalsData, type FundamentalsField, type ValuationAssumptions, type WatchItem } from '../domain/types';
import { FUNDAMENTALS_PROVIDERS, refreshFundamentals } from '../services/fundamentals/fundamentalsService';
import { refreshQuotes } from '../services/quotes/quoteService';
import { PROVIDERS } from '../services/quotes/providers';
import { KpiCard, Pnl, notifyError, notifyOk } from '../ui/components';
import { fmtDateTime, fmtPct, fmtPrice } from '../ui/format';
import type { AppData } from '../hooks/useAppData';

const FIELD_INFO: Record<FundamentalsField, { label: string; help: string; suffix?: string }> = {
  eps: { label: 'Beneficio por acción (BPA, 12 meses)', help: 'Graham y Lynch' },
  bookValuePerShare: { label: 'Valor libro por acción', help: 'Número de Graham (referencia)' },
  fcfPerShare: { label: 'Flujo de caja libre por acción', help: 'DCF y DCF de Pabrai' },
  growthPct: { label: 'Crecimiento esperado (% anual, 5 años)', help: 'Todos los modelos. El dato del proveedor es histórico: ajustalo si esperás otra cosa', suffix: ' %' },
  dividendPerShare: { label: 'Dividendo anual por acción', help: 'Lynch (rendimiento por dividendo)' },
};
const FIELDS = Object.keys(FIELD_INFO) as FundamentalsField[];

const ASSUMPTIONS: { key: keyof ValuationAssumptions; label: string; help: string; suffix?: string }[] = [
  { key: 'aaaYieldPct', label: 'Rendimiento bonos AAA (Y)', help: 'Graham: V = BPA × (8,5 + 2g) × 4,4 / Y', suffix: ' %' },
  { key: 'maxGrowthPct', label: 'Tope de crecimiento', help: 'Evita valuaciones irreales con crecimientos altos', suffix: ' %' },
  { key: 'discountRatePct', label: 'Tasa de descuento DCF', help: 'Costo de oportunidad / retorno exigido', suffix: ' %' },
  { key: 'terminalGrowthPct', label: 'Crecimiento perpetuo DCF', help: 'Valor terminal de Gordon (≈ inflación / PBI)', suffix: ' %' },
  { key: 'pabraiDiscountRatePct', label: 'Tasa exigida Pabrai', help: 'Pabrai busca retornos altos: tasa exigente', suffix: ' %' },
  { key: 'pabraiExitMultiple', label: 'Múltiplo de salida Pabrai', help: 'Venta al año 10 a N × FCF', suffix: '×' },
  { key: 'marginOfSafetyPct', label: 'Margen de seguridad', help: 'Precio de compra = objetivo × (1 − margen)', suffix: ' %' },
];

/** Análisis de un ticker con los datos guardados (para la tabla de la watchlist). */
export function analysisFor(data: AppData, ticker: string): IntrinsicAnalysis | null {
  const f = data.fundamentals.get(ticker);
  if (!f) return null;
  return analyzeIntrinsic(data.quotes.get(ticker)?.price, effectiveFundamentals(f), data.settings.valuation ?? DEFAULT_VALUATION);
}

export function VerdictBadge({ an, currency, onClick }: { an: IntrinsicAnalysis | null; currency?: string; onClick?: () => void }) {
  if (!an) {
    return (
      <Button size="compact-xs" variant="light" onClick={onClick}>
        Analizar
      </Button>
    );
  }
  return (
    <Tooltip label={`${VERDICT_LABEL[an.verdict]} · ${an.validModels} de 4 modelos aplican. Clic para ver el detalle.`}>
      <Group gap={6} wrap="nowrap" style={{ cursor: 'pointer' }} onClick={onClick}>
        <Badge color={VERDICT_COLOR[an.verdict]} variant="light" size="sm">
          {an.verdict === 'NO_DATA' ? 'Completar datos' : VERDICT_LABEL[an.verdict].replace(' (con margen de seguridad)', '')}
        </Badge>
        {an.target !== null && (
          <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
            obj. {fmtPrice(an.target, currency)}
          </Text>
        )}
      </Group>
    </Tooltip>
  );
}

const toInput = (v: number | undefined): number | string => (v === undefined ? '' : v);
const fromInput = (v: number | string): number | undefined => (v === '' || v === null || !Number.isFinite(Number(v)) ? undefined : Number(v));

export function AnalysisModal({ ticker, item, onClose }: { ticker: string; item?: WatchItem; onClose: () => void }) {
  const data = useData();
  const f = data.fundamentals.get(ticker);
  const quote = data.quotes.get(ticker);
  const currency = quote?.currency ?? item?.currency ?? data.instruments.find((i) => i.ticker === ticker)?.currency;
  const [overrides, setOverrides] = useState<Record<FundamentalsField, number | string>>(() => Object.fromEntries(FIELDS.map((k) => [k, toInput(f?.overrides?.[k])])) as never);
  const [assume, setAssume] = useState<ValuationAssumptions>(data.settings.valuation ?? DEFAULT_VALUATION);
  const [loading, setLoading] = useState(false);
  const hasFundamentalsProvider = data.settings.providers.some((p) => p.enabled && p.apiKey.trim() && FUNDAMENTALS_PROVIDERS.includes(p.id));

  const fetchNow = async (force: boolean) => {
    setLoading(true);
    try {
      // Primero la cotización (algunos datos se derivan del precio), luego los fundamentales.
      await refreshQuotes([ticker]).catch(() => undefined);
      const r = await refreshFundamentals(ticker, { force });
      if (r === null) notifyError(new Error('Configurá una API key de Finnhub o Alpha Vantage para obtener datos fundamentales, o cargalos a mano.'));
    } catch (e) {
      notifyError(e);
    } finally {
      setLoading(false);
    }
  };
  // Al abrir: si no hay datos (o son viejos) se consultan automáticamente.
  useEffect(() => {
    if (hasFundamentalsProvider) void fetchNow(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticker]);

  const ov: FundamentalsData = Object.fromEntries(FIELDS.map((k) => [k, fromInput(overrides[k])]).filter(([, v]) => v !== undefined));
  const inputs = effectiveFundamentals({ fetched: f?.fetched ?? {}, overrides: ov });
  const an = useMemo(() => analyzeIntrinsic(quote?.price, inputs, assume), [quote?.price, JSON.stringify(inputs), assume]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirtyInputs = FIELDS.some((k) => fromInput(overrides[k]) !== f?.overrides?.[k]);
  const dirtyAssume = JSON.stringify(assume) !== JSON.stringify(data.settings.valuation ?? DEFAULT_VALUATION);
  const currencyMismatch = f?.currency && currency && f.currency !== currency;

  const saveAll = async () => {
    try {
      if (dirtyInputs) await saveFundamentalOverrides(ticker, ov);
      if (dirtyAssume) await saveSettings({ valuation: assume });
      notifyOk('Análisis guardado');
    } catch (e) {
      notifyError(e);
    }
  };
  const applyAlert = async () => {
    if (!item || an.buyBelow === null) return;
    try {
      await saveWatchItem({ ...item, targetPrice: an.buyBelow, alertType: 'BELOW' });
      notifyOk(`Alerta configurada: avisar si ${ticker} cae a ${fmtPrice(an.buyBelow, currency)} o menos`);
    } catch (e) {
      notifyError(e);
    }
  };

  return (
    <Modal opened onClose={onClose} size="xl" title={<Text fw={600}>Análisis de valor · {ticker}{item?.name && item.name !== ticker ? ` — ${item.name}` : ''}</Text>}>
      <Stack gap="md">
        <SimpleGrid cols={{ base: 2, sm: 4 }}>
          <KpiCard label="Precio actual" value={fmtPrice(quote?.price, currency)} sub={quote ? `Actualizado ${fmtDateTime(quote.fetchedAt)}` : 'Sin cotización'} />
          <KpiCard label="Precio objetivo" value={fmtPrice(an.target, currency)} sub={an.validModels ? `Mediana de ${an.validModels} ${an.validModels === 1 ? 'modelo' : 'modelos'}` : 'Faltan datos'} hint="Mediana de los valores intrínsecos de los modelos que aplican: menos sensible a un modelo extremo que el promedio." />
          <KpiCard label="Comprar por debajo de" value={fmtPrice(an.buyBelow, currency)} sub={`Margen de seguridad ${fmtPct(assume.marginOfSafetyPct, { dp: 0 })}`} />
          <KpiCard
            label="Veredicto"
            value={<Badge size="lg" color={VERDICT_COLOR[an.verdict]} variant="light" style={{ whiteSpace: 'normal', height: 'auto', padding: '4px 8px' }}>{VERDICT_LABEL[an.verdict]}</Badge>}
            sub={an.upsidePct !== null ? <>Potencial hasta el objetivo: <Pnl value={an.upsidePct} pct /></> : undefined}
          />
        </SimpleGrid>

        {loading && (
          <Group gap="xs">
            <Loader size="xs" />
            <Text size="sm" c="dimmed">Consultando datos fundamentales…</Text>
          </Group>
        )}
        {!hasFundamentalsProvider && (
          <Alert color="blue" variant="light">
            Para obtener los datos automáticamente configurá una API key de Finnhub o Alpha Vantage en <Anchor href="#/settings">Configuración</Anchor>. También podés cargarlos a mano abajo.
          </Alert>
        )}
        {f?.fetchError && !loading && (
          <Alert color="yellow" variant="light" title="Algunos datos no se pudieron obtener">
            {f.fetchError}
          </Alert>
        )}
        {currencyMismatch && (
          <Alert color="yellow" variant="light">
            El proveedor informa los fundamentales en {f?.currency} y la cotización está en {currency}. Revisá los datos antes de comparar.
          </Alert>
        )}

        <Table striped withTableBorder verticalSpacing="xs">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Modelo</Table.Th>
              <Table.Th ta="right">Valor intrínseco</Table.Th>
              <Table.Th ta="right">vs. precio</Table.Th>
              <Table.Th>Cálculo</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {an.models.map((m) => (
              <Table.Tr key={m.id}>
                <Table.Td fw={600} style={{ whiteSpace: 'nowrap' }}>{m.name}</Table.Td>
                <Table.Td ta="right" style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{m.value === null ? '—' : fmtPrice(m.value, currency)}</Table.Td>
                <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>{m.upsidePct === null ? '—' : <Pnl value={m.upsidePct} pct />}</Table.Td>
                <Table.Td>
                  {m.value === null ? (
                    <Text size="xs" c="dimmed">No aplica: {m.reason}</Text>
                  ) : (
                    <Stack gap={0}>
                      <Text size="xs">{m.detail}</Text>
                      {m.extra?.map((e) => (
                        <Text size="xs" c="dimmed" key={e.label}>{e.label}: {e.value}</Text>
                      ))}
                    </Stack>
                  )}
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>

        <Accordion variant="contained" multiple defaultValue={an.validModels < 4 ? ['inputs'] : []}>
          <Accordion.Item value="inputs">
            <Accordion.Control>
              Datos de la empresa (por acción){f?.fetchedAt ? ` · obtenidos ${fmtDateTime(f.fetchedAt)}` : ''}
            </Accordion.Control>
            <Accordion.Panel>
              <Text size="xs" c="dimmed" mb="sm">
                El valor gris es el del proveedor. Escribí un valor para reemplazarlo (por ejemplo, tu propia estimación de crecimiento); dejalo vacío para volver al del proveedor.
              </Text>
              <SimpleGrid cols={{ base: 1, sm: 2 }}>
                {FIELDS.map((k) => (
                  <NumberInput
                    key={k}
                    label={FIELD_INFO[k].label}
                    description={`${FIELD_INFO[k].help}. ${f?.sources?.[k] ? `Fuente: ${f.sources[k]}` : 'Sin dato del proveedor'}`}
                    placeholder={f?.fetched?.[k] !== undefined ? String(Math.round(f.fetched[k]! * 100) / 100).replace('.', ',') : 'Sin dato'}
                    value={overrides[k]}
                    onChange={(v) => setOverrides((s) => ({ ...s, [k]: v }))}
                    decimalScale={4}
                    decimalSeparator=","
                    thousandSeparator="."
                    suffix={FIELD_INFO[k].suffix}
                    allowNegative={k !== 'dividendPerShare'}
                  />
                ))}
              </SimpleGrid>
              {an.growthUsedPct !== null && inputs.growthPct !== undefined && inputs.growthPct > assume.maxGrowthPct && (
                <Text size="xs" c="orange" mt="xs">
                  El crecimiento ({fmtPct(inputs.growthPct)}) supera el tope: se usa {fmtPct(an.growthUsedPct)}.
                </Text>
              )}
              <Group mt="sm" gap="xs">
                <Button size="xs" variant="light" leftSection={<IconRefresh size={14} />} loading={loading} disabled={!hasFundamentalsProvider} onClick={() => fetchNow(true)}>
                  Actualizar desde proveedores
                </Button>
                <Text size="xs" c="dimmed">
                  Proveedores: {FUNDAMENTALS_PROVIDERS.map((id) => PROVIDERS[id].label).join(', ')} (se reconsultan como máximo cada 7 días).
                </Text>
              </Group>
            </Accordion.Panel>
          </Accordion.Item>
          <Accordion.Item value="assumptions">
            <Accordion.Control>Supuestos de los modelos (se aplican a todas las empresas)</Accordion.Control>
            <Accordion.Panel>
              <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }}>
                {ASSUMPTIONS.map((a) => (
                  <NumberInput
                    key={a.key}
                    label={a.label}
                    description={a.help}
                    value={assume[a.key]}
                    onChange={(v) => Number.isFinite(Number(v)) && v !== '' && setAssume((s) => ({ ...s, [a.key]: Number(v) }))}
                    decimalScale={2}
                    decimalSeparator=","
                    suffix={a.suffix}
                    min={0}
                  />
                ))}
              </SimpleGrid>
              <Button size="xs" variant="subtle" mt="sm" onClick={() => setAssume(DEFAULT_VALUATION)}>
                Restablecer valores por defecto
              </Button>
            </Accordion.Panel>
          </Accordion.Item>
        </Accordion>

        <Text size="xs" c="dimmed">
          Estimaciones basadas en datos históricos y supuestos editables; no constituyen una recomendación de inversión. Graham y Lynch usan beneficios; los DCF usan flujo de caja libre.
        </Text>
        <Group justify="space-between">
          {item ? (
            <Button variant="light" disabled={an.buyBelow === null} onClick={applyAlert}>
              Avisarme si cae a {fmtPrice(an.buyBelow, currency)}
            </Button>
          ) : (
            <span />
          )}
          <Group gap="xs">
            <Button variant="default" onClick={onClose}>
              Cerrar
            </Button>
            <Button disabled={!dirtyInputs && !dirtyAssume} onClick={saveAll}>
              Guardar cambios
            </Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}
