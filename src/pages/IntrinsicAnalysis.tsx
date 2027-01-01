import { useEffect, useMemo, useState } from 'react';
import { Accordion, Alert, Anchor, Badge, Button, Group, Loader, Modal, NumberInput, SegmentedControl, SimpleGrid, Stack, Table, Text, Tooltip } from '@mantine/core';
import { IconRefresh } from '@tabler/icons-react';
import { useData } from '../app/DataContext';
import { saveFundamentalOverrides, saveScenario, saveSettings, saveWatchItem } from '../db/repositories';
import { analyzeIntrinsic, effectiveFundamentals, isReit, VERDICT_COLOR, VERDICT_LABEL, type IntrinsicAnalysis } from '../domain/intrinsic';
import { todayISO } from '../domain/dates';
import { newReportSince } from '../domain/earnings';
import { effectiveQuality, qualityChecks, type CheckStatus } from '../domain/quality';
import { defaultScenario, revenuePerShare } from '../domain/scenarios';
import { DEFAULT_VALUATION, type FundamentalsData, type FundamentalsField, type ScenarioInputs, type ValuationAssumptions, type WatchItem } from '../domain/types';
import { FUNDAMENTALS_PROVIDERS, isRevenueGrowthProxy, refreshEarningsDates, refreshFundamentals, refreshStatements, STATEMENTS_CALLS, STATEMENTS_PROVIDER } from '../services/fundamentals/fundamentalsService';
import { refreshQuotes } from '../services/quotes/quoteService';
import { PROVIDERS } from '../services/quotes/providers';
import { KpiCard, Pnl, notifyError, notifyOk } from '../ui/components';
import { fmtDate, fmtDateTime, fmtPct, fmtPrice } from '../ui/format';
import { PillarsSection, ScenarioSection } from './ValueTools';
import type { AppData } from '../hooks/useAppData';

const FIELD_INFO: Record<FundamentalsField, { label: string; help: string; suffix?: string }> = {
  eps: { label: 'Beneficio por acción (BPA, 12 meses)', help: 'Graham y Lynch' },
  bookValuePerShare: { label: 'Valor libro por acción', help: 'Número de Graham (referencia)' },
  fcfPerShare: { label: 'Flujo de caja libre por acción', help: 'DCF y DCF de Pabrai' },
  growthPct: { label: 'Crecimiento esperado (% anual, 5 años)', help: 'Todos los modelos. El dato del proveedor es histórico: ajustalo si esperás otra cosa', suffix: ' %' },
  dividendPerShare: { label: 'Dividendo anual por acción', help: 'Lynch (rendimiento por dividendo)' },
  ffoPerShare: { label: 'FFO por acción', help: 'REITs: beneficio neto + depreciación inmobiliaria − ganancias por venta de propiedades' },
  affoPerShare: { label: 'AFFO por acción', help: 'REITs: FFO − capex de mantenimiento. Si lo cargás, se usa en lugar del FFO (más conservador)' },
};
const FIELDS = Object.keys(FIELD_INFO) as FundamentalsField[];
const REIT_FIELDS: FundamentalsField[] = ['ffoPerShare', 'affoPerShare', 'dividendPerShare', 'growthPct', 'eps', 'bookValuePerShare'];
const COMMON_FIELDS: FundamentalsField[] = ['eps', 'bookValuePerShare', 'fcfPerShare', 'growthPct', 'dividendPerShare'];
const REIT_HELP: Partial<Record<FundamentalsField, string>> = {
  eps: 'Solo informativo en REITs (no se usa)',
  bookValuePerShare: 'Solo informativo en REITs (no se usa)',
  growthPct: 'Crecimiento esperado del FFO y del dividendo (en REITs suele estar entre 2 y 5 %). El dato del proveedor se basa en el BPA: revisalo',
  dividendPerShare: 'Dividendo descontado (Gordon), payout y Lynch',
};

const ASSUMPTIONS: { key: keyof ValuationAssumptions; label: string; help: string; suffix?: string }[] = [
  { key: 'aaaYieldPct', label: 'Rendimiento bonos AAA (Y)', help: 'Graham: V = BPA × (8,5 + 2g) × 4,4 / Y', suffix: ' %' },
  { key: 'maxGrowthPct', label: 'Tope de crecimiento', help: 'Evita valuaciones irreales con crecimientos altos', suffix: ' %' },
  { key: 'discountRatePct', label: 'Tasa de descuento DCF', help: 'Costo de oportunidad / retorno exigido', suffix: ' %' },
  { key: 'terminalGrowthPct', label: 'Crecimiento perpetuo DCF', help: 'Valor terminal de Gordon (≈ inflación / PBI)', suffix: ' %' },
  { key: 'pabraiDiscountRatePct', label: 'Tasa exigida Pabrai', help: 'Pabrai busca retornos altos: tasa exigente', suffix: ' %' },
  { key: 'pabraiExitMultiple', label: 'Múltiplo de salida Pabrai', help: 'Venta al año 10 a N × FCF', suffix: '×' },
  { key: 'marginOfSafetyPct', label: 'Margen de seguridad', help: 'Precio de compra = objetivo × (1 − margen)', suffix: ' %' },
  { key: 'reitFairPffo', label: 'REITs: P/FFO justo', help: 'Múltiplo P/FFO (o P/AFFO) razonable; varía por sector (≈ 12–20×)', suffix: '×' },
  { key: 'reitRequiredReturnPct', label: 'REITs: retorno exigido (Gordon)', help: 'r en V = D × (1 + g) / (r − g)', suffix: ' %' },
];

/** Análisis de un ticker con los datos guardados (para la tabla de la watchlist). */
export function analysisFor(data: AppData, ticker: string): IntrinsicAnalysis | null {
  const f = data.fundamentals.get(ticker);
  if (!f) return null;
  return analyzeIntrinsic(data.quotes.get(ticker)?.price, effectiveFundamentals(f), data.settings.valuation ?? DEFAULT_VALUATION, { reit: isReit(f) });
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
    <Tooltip label={`${VERDICT_LABEL[an.verdict]} · ${an.validModels} ${an.validModels === 1 ? 'modelo aplica' : 'modelos aplican'}${an.reit ? ' (valuado como REIT)' : ''}. Clic para ver el detalle.`}>
      <Group gap={6} wrap="nowrap" style={{ cursor: 'pointer' }} onClick={onClick}>
        {an.reit && (
          <Badge color="grape" variant="outline" size="xs">
            REIT
          </Badge>
        )}
        <Badge miw="max-content" color={VERDICT_COLOR[an.verdict]} variant="light" size="sm">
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

const CHECK_BADGE: Record<CheckStatus, { label: string; color: string }> = {
  OK: { label: 'Bien', color: 'teal' },
  WARN: { label: 'Revisar', color: 'orange' },
  NO_DATA: { label: 'Sin datos', color: 'gray' },
};

/** Calidad del negocio: qué investigar antes de confiar en el precio objetivo (no lo modifica). */
function QualitySection({ ticker, inputs, reit, busy }: { ticker: string; inputs: FundamentalsData; reit: boolean; busy: boolean }) {
  const data = useData();
  const f = data.fundamentals.get(ticker);
  const [loading, setLoading] = useState(false);
  const checks = qualityChecks(effectiveQuality(f), inputs, { reit });
  const warnings = checks.filter((c) => c.status === 'WARN').length;
  const known = checks.filter((c) => c.status !== 'NO_DATA').length;
  const hasProvider = data.settings.providers.some((p) => p.id === STATEMENTS_PROVIDER && p.enabled && p.apiKey.trim());

  const report = newReportSince(f, todayISO());
  const next = f?.earnings?.next && f.earnings.next >= todayISO() ? f.earnings.next : undefined;

  const load = async () => {
    setLoading(true);
    try {
      await refreshStatements(ticker);
      notifyOk('Estados contables actualizados');
    } catch (e) {
      notifyError(e);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Stack gap="xs">
      <Group justify="space-between">
        <Group gap="xs">
          <Text fw={600}>Calidad y alertas</Text>
          {known > 0 && (
            <Badge color={warnings ? 'orange' : 'teal'} variant="light" size="sm">
              {warnings ? `${warnings} para revisar` : 'Sin alertas'} · {known} de {checks.length} con datos
            </Badge>
          )}
        </Group>
        <Button size="xs" variant={!f?.statements ? 'light' : report.available ? 'filled' : 'default'} leftSection={<IconRefresh size={14} />} loading={loading} disabled={!hasProvider || busy} onClick={load}>
          {f?.statements ? 'Actualizar' : 'Traer'} estados contables
        </Button>
      </Group>
      <Text size="xs" c="dimmed">
        No cambia el precio objetivo: señala qué conviene investigar. Los umbrales son orientativos y no se adaptan a bancos ni aseguradoras.{' '}
        {hasProvider
          ? `Traer los estados usa ${STATEMENTS_CALLS} de las 25 llamadas diarias gratuitas de Alpha Vantage y puede demorar hasta un minuto.`
          : 'Para completar los datos hace falta una API key de Alpha Vantage.'}
        {reit && ' En los REITs solo se muestran las métricas que la depreciación no distorsiona.'}
      </Text>
      {(f?.statements || next) && (
        <Stack gap={2}>
          {f?.statements && (
            <Text size="sm">
              Última actualización: <b>{fmtDateTime(f.statements.fetchedAt)}</b>
              {f.statements.quarter && ` · incluye hasta el trimestre cerrado el ${fmtDate(f.statements.quarter)}`}
            </Text>
          )}
          {next && (
            <Text size="sm">
              Próximos resultados: <b>{fmtDate(next)}</b> (fecha estimada por Finnhub)
              {f?.statements && !report.available && '. Hasta entonces no hace falta actualizar.'}
            </Text>
          )}
          {report.available && (
            <Text size="sm" c="orange">
              {report.reportedOn ? `La empresa presentó resultados el ${fmtDate(report.reportedOn)}` : 'Ya pasó más de un trimestre desde el último balance guardado'}: conviene actualizar. Alpha Vantage puede demorar unos días en publicarlos.
            </Text>
          )}
        </Stack>
      )}
      <Table withTableBorder verticalSpacing="xs">
        <Table.Tbody>
          {checks.map((c) => (
            <Table.Tr key={c.id}>
              <Table.Td fw={600}>{c.name}</Table.Td>
              <Table.Td>
                <Badge color={CHECK_BADGE[c.status].color} variant="light" size="sm">
                  {CHECK_BADGE[c.status].label}
                </Badge>
              </Table.Td>
              <Table.Td>
                <Text size="xs">{c.detail}</Text>
                <Text size="xs" c="dimmed">{c.note}</Text>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Stack>
  );
}

const toInput = (v: number | undefined): number | string => (v === undefined ? '' : v);
const fromInput = (v: number | string): number | undefined => (v === '' || v === null || !Number.isFinite(Number(v)) ? undefined : Number(v));

export function AnalysisModal({ ticker, item, name, onClose }: { ticker: string; item?: WatchItem; name?: string; onClose: () => void }) {
  const data = useData();
  const f = data.fundamentals.get(ticker);
  const quote = data.quotes.get(ticker);
  const currency = quote?.currency ?? item?.currency ?? data.instruments.find((i) => i.ticker === ticker)?.currency;
  const [overrides, setOverrides] = useState<Record<FundamentalsField, number | string>>(() => Object.fromEntries(FIELDS.map((k) => [k, toInput(f?.overrides?.[k])])) as never);
  const [assume, setAssume] = useState<ValuationAssumptions>(data.settings.valuation ?? DEFAULT_VALUATION);
  const [reitOverride, setReitOverride] = useState<boolean | undefined>(f?.isReitOverride);
  const reit = reitOverride ?? f?.isReit ?? false;
  const shownFields = reit ? REIT_FIELDS : COMMON_FIELDS;
  const [scenario, setScenario] = useState<ScenarioInputs | undefined>(f?.scenario);
  const [loading, setLoading] = useState(false);
  const hasFundamentalsProvider = data.settings.providers.some((p) => p.enabled && p.apiKey.trim() && FUNDAMENTALS_PROVIDERS.includes(p.id));

  const fetchNow = async (force: boolean) => {
    setLoading(true);
    try {
      // Primero la cotización (algunos datos se derivan del precio), luego los fundamentales.
      await refreshQuotes([ticker]).catch(() => undefined);
      const r = await refreshFundamentals(ticker, { force });
      // Dato complementario: si falla, el análisis sigue igual.
      await refreshEarningsDates(ticker, { force }).catch(() => undefined);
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
  const an = useMemo(() => analyzeIntrinsic(quote?.price, inputs, assume, { reit }), [quote?.price, JSON.stringify(inputs), assume, reit]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirtyInputs = FIELDS.some((k) => fromInput(overrides[k]) !== f?.overrides?.[k]) || reitOverride !== f?.isReitOverride;
  const dirtyAssume = JSON.stringify(assume) !== JSON.stringify(data.settings.valuation ?? DEFAULT_VALUATION);
  const dirtyScenario = JSON.stringify(scenario) !== JSON.stringify(f?.scenario);
  const quality = effectiveQuality(f);
  const currencies = { quote: currency, statements: f?.statements?.currency };
  const rps = revenuePerShare(quality, inputs, currencies);
  const currencyMismatch = f?.currency && currency && f.currency !== currency;

  const saveAll = async () => {
    try {
      if (dirtyInputs) await saveFundamentalOverrides(ticker, ov, reitOverride);
      if (dirtyScenario) await saveScenario(ticker, scenario);
      if (dirtyAssume) await saveSettings({ valuation: assume });
      notifyOk('Análisis guardado');
    } catch (e) {
      notifyError(e);
    }
  };
  /** Guarda los supuestos de los escenarios si cambiaron; los sugeridos sin tocar no se guardan. */
  const saveScenarioInputs = async (): Promise<boolean> => {
    try {
      if (dirtyScenario) await saveScenario(ticker, scenario);
      return true;
    } catch (e) {
      notifyError(e);
      return false;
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
    <Modal opened onClose={onClose} size="xl" title={<Text fw={600}>Análisis de valor · {ticker}{(item?.name ?? name) && (item?.name ?? name) !== ticker ? ` — ${item?.name ?? name}` : ''}</Text>}>
      <Stack gap="md">
        <SimpleGrid cols={{ base: 2, sm: 4 }}>
          <KpiCard label="Precio actual" value={fmtPrice(quote?.price, currency)} sub={quote ? `Actualizado ${fmtDateTime(quote.fetchedAt)}` : 'Sin cotización'} />
          <KpiCard label="Precio objetivo" value={fmtPrice(an.target, currency)} sub={an.validModels ? `Mediana de ${an.validModels} ${an.validModels === 1 ? 'modelo' : 'modelos'}` : 'Faltan datos'} hint="Mediana de los valores intrínsecos de los modelos que aplican: menos sensible a un modelo extremo que el promedio." />
          <KpiCard label="Comprar por debajo de" value={fmtPrice(an.buyBelow, currency)} sub={`Margen de seguridad ${fmtPct(assume.marginOfSafetyPct, { dp: 0 })}`} />
          <KpiCard
            label="Veredicto"
            value={<Text fw={700} fz="lg" lh={1.25} c={`${VERDICT_COLOR[an.verdict]}.8`}>{VERDICT_LABEL[an.verdict]}</Text>}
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
        {isRevenueGrowthProxy(f) && fromInput(overrides.growthPct) === undefined && (
          <Alert color="yellow" variant="light" title="Crecimiento aproximado con los ingresos">
            Finnhub no informa crecimiento del beneficio por acción (suele pasar si hubo pérdidas). Se usa el de los ingresos ({fmtPct(f?.fetched.growthPct ?? 0)}, con tope de {fmtPct(assume.maxGrowthPct, { dp: 0 })}), que puede inflar el precio objetivo. Conviene cargar tu propia estimación abajo.
          </Alert>
        )}
        {currencyMismatch && (
          <Alert color="yellow" variant="light">
            El proveedor informa los fundamentales en {f?.currency} y la cotización está en {currency}. Revisá los datos antes de comparar.
          </Alert>
        )}

        <Group gap="sm" align="center" wrap="wrap">
          <Text size="sm" fw={500}>Tipo de valuación</Text>
          <SegmentedControl
            size="xs"
            value={reit ? 'reit' : 'common'}
            onChange={(v) => setReitOverride(v === 'reit')}
            data={[
              { value: 'common', label: 'Empresa' },
              { value: 'reit', label: 'REIT' },
            ]}
            aria-label="Tipo de valuación"
          />
          <Text size="xs" c="dimmed">
            {reitOverride !== undefined
              ? 'Elegido por vos.'
              : f?.isReit !== undefined
                ? `Detectado: ${f.isReit ? 'REIT' : 'no es REIT'} — ${f.sources?.isReit ?? 'proveedor'}.`
                : 'Sin clasificación del proveedor.'}{' '}
            {reitOverride !== undefined && f?.isReit !== undefined && (
              <Anchor size="xs" component="button" onClick={() => setReitOverride(undefined)}>
                Usar la detección automática
              </Anchor>
            )}
          </Text>
        </Group>
        {reit && (
          <Text size="xs" c="dimmed" mt={-8}>
            En los REITs la depreciación de los inmuebles deprime el BPA, así que se valúan con FFO/AFFO (flujo distribuible) y con el dividendo, que por ley es al menos el 90 % del resultado. Graham no aplica.
          </Text>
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

        <QualitySection ticker={ticker} inputs={inputs} reit={reit} busy={loading} />
        {!reit && (
          <>
            <PillarsSection quality={quality} price={quote?.price} currency={currencies} />
            <ScenarioSection
              quality={quality}
              rps={rps}
              scenario={scenario ?? defaultScenario(quality, inputs, rps, assume)}
              custom={scenario !== undefined}
              onChange={setScenario}
              onReset={() => setScenario(undefined)}
              onCalculate={saveScenarioInputs}
              price={quote?.price}
              currency={currency}
            />
          </>
        )}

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
                {shownFields.map((k) => (
                  <NumberInput
                    key={k}
                    label={FIELD_INFO[k].label}
                    description={`${(reit && REIT_HELP[k]) || FIELD_INFO[k].help}. ${f?.sources?.[k] ? `Fuente: ${f.sources[k]}` : 'Sin dato del proveedor'}`}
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
                  Proveedores: {FUNDAMENTALS_PROVIDERS.map((id) => PROVIDERS[id].label).join(', ')} (se reconsultan como máximo cada 7 días). Alpha Vantage solo se usa si Finnhub falla o para el FFO de los REITs.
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
          Estimaciones basadas en datos históricos y supuestos editables; pueden fallar y no deben usarse para invertir. No constituyen una recomendación de inversión (<Anchor href="#/disclaimer" size="xs">aviso legal / legal disclaimer</Anchor>). Graham y Lynch usan beneficios; los DCF usan flujo de caja libre.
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
            <Button disabled={!dirtyInputs && !dirtyAssume && !dirtyScenario} onClick={saveAll}>
              Guardar cambios
            </Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}
