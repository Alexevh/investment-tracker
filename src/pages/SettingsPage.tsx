import { useState } from 'react';
import { ActionIcon, Anchor, Badge, Button, Card, Group, NumberInput, PasswordInput, SimpleGrid, Stack, Switch, Table, Text, TextInput } from '@mantine/core';
import { IconArrowDown, IconArrowUp, IconPlugConnected, IconTrash } from '@tabler/icons-react';
import { useData } from '../app/DataContext';
import { saveSettings } from '../db/repositories';
import { PROVIDERS } from '../services/quotes/providers';
import { providerQuota } from '../services/quotes/quota';
import { dailyCalls, resetProviderCooldowns, testProvider } from '../services/quotes/quoteService';
import { deleteFx, refreshFx, setManualFx } from '../services/fx/fxService';
import { neededCurrencies } from '../hooks/useAppData';
import { useQuoteStatus } from '../store/quoteStore';
import type { ProviderConfig } from '../domain/types';
import { CurrencyInput, PageHeader, SectionCard, Warn, confirmDelete, notifyError, notifyOk } from '../ui/components';
import { fmtDate, fmtDateTime } from '../ui/format';
import { BackupSection } from './BackupSection';

function ProvidersSection() {
  const data = useData();
  const [providers, setProviders] = useState<ProviderConfig[]>(data.settings.providers);
  const [testing, setTesting] = useState<string | null>(null);
  const status = useQuoteStatus((s) => s.providerStatus);

  const update = (i: number, patch: Partial<ProviderConfig>) => setProviders(providers.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const move = (i: number, dir: -1 | 1) => {
    const next = [...providers];
    const [x] = next.splice(i, 1);
    next.splice(i + dir, 0, x);
    setProviders(next);
  };
  const save = async () => {
    await saveSettings({ providers });
    resetProviderCooldowns();
    notifyOk('Proveedores guardados');
  };
  const test = async (p: ProviderConfig) => {
    setTesting(p.id);
    try {
      notifyOk(`${PROVIDERS[p.id].label} OK · ${await testProvider(p.id, p.apiKey)}`);
    } catch (e) {
      notifyError(e);
    } finally {
      setTesting(null);
    }
  };

  return (
    <SectionCard
      title="Proveedores de cotizaciones"
      description="Se usan en el orden indicado; si uno falla para un ticker se prueba el siguiente. Las claves se guardan solo en este navegador (IndexedDB) y solo se envían al proveedor correspondiente."
      actions={<Button onClick={save}>Guardar proveedores</Button>}
    >
      <Stack gap="sm">
        {providers.map((p, i) => {
          const meta = PROVIDERS[p.id];
          const st = status[p.id];
          const quota = providerQuota(p.id);
          return (
            <Card key={p.id} withBorder p="sm">
              <Group justify="space-between" wrap="nowrap" align="flex-start">
                <Group gap="sm" wrap="nowrap" align="flex-start">
                  <Stack gap={0}>
                    <ActionIcon size="xs" variant="subtle" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Subir">
                      <IconArrowUp size={12} />
                    </ActionIcon>
                    <ActionIcon size="xs" variant="subtle" disabled={i === providers.length - 1} onClick={() => move(i, 1)} aria-label="Bajar">
                      <IconArrowDown size={12} />
                    </ActionIcon>
                  </Stack>
                  <div>
                    <Group gap="xs">
                      <Text fw={600}>
                        {i + 1}. {meta.label}
                      </Text>
                      {st && !st.ok && <Badge color="red" variant="light" size="sm">{st.message}</Badge>}
                      {st?.ok && <Badge color="teal" variant="light" size="sm">OK</Badge>}
                      <Badge color="gray" variant="outline" size="sm">
                        {quota ? `cupo usado: ${quota.used} / ${quota.limit}` : `hoy: ${dailyCalls(p.id)} llamadas`}
                      </Badge>
                    </Group>
                    <Text size="xs" c="dimmed" maw={560}>
                      {meta.notes}{' '}
                      <Anchor href={meta.website} target="_blank" rel="noreferrer noopener" size="xs">
                        Obtener API key gratuita
                      </Anchor>
                    </Text>
                  </div>
                </Group>
                <Switch checked={p.enabled} onChange={(e) => update(i, { enabled: e.currentTarget.checked })} label="Activo" />
              </Group>
              <Group mt="xs" align="flex-end">
                <PasswordInput style={{ flex: 1 }} size="xs" label="API key" value={p.apiKey} onChange={(e) => update(i, { apiKey: e.currentTarget.value })} autoComplete="off" />
                <Button size="xs" variant="default" leftSection={<IconPlugConnected size={14} />} loading={testing === p.id} disabled={!p.apiKey.trim()} onClick={() => test(p)}>
                  Probar
                </Button>
              </Group>
            </Card>
          );
        })}
      </Stack>
    </SectionCard>
  );
}

function GeneralSection() {
  const data = useData();
  const [f, setF] = useState({
    reportingCurrency: data.settings.reportingCurrency,
    autoRefreshMinutes: data.settings.autoRefreshMinutes,
    cacheTtlMinutes: data.settings.cacheTtlMinutes,
    staleAfterMinutes: data.settings.staleAfterMinutes,
  });
  const save = async () => {
    try {
      if (!/^[A-Z]{3}$/.test(f.reportingCurrency)) throw new Error('Moneda de reporte inválida');
      await saveSettings(f);
      notifyOk('Configuración guardada');
    } catch (e) {
      notifyError(e);
    }
  };
  return (
    <SectionCard title="General" actions={<Button onClick={save}>Guardar</Button>}>
      <SimpleGrid cols={{ base: 1, sm: 2 }}>
        <CurrencyInput label="Moneda de reporte (consolidación)" value={f.reportingCurrency} onChange={(v) => setF({ ...f, reportingCurrency: v })} />
        <NumberInput
          label="Consultar cotizaciones online cada (minutos)"
          description="Fuera de este intervalo solo se consulta al agregar una posición o con el botón de actualizar"
          min={30}
          value={f.autoRefreshMinutes}
          onChange={(v) => setF({ ...f, autoRefreshMinutes: Math.max(30, Number(v) || 120), cacheTtlMinutes: Math.max(30, Number(v) || 120) })}
        />
        <NumberInput label="Marcar como desactualizada después de (minutos)" min={1} value={f.staleAfterMinutes} onChange={(v) => setF({ ...f, staleAfterMinutes: Number(v) || 60 })} />
      </SimpleGrid>
    </SectionCard>
  );
}

function FxSection() {
  const data = useData();
  const rc = data.settings.reportingCurrency;
  const fxError = useQuoteStatus((s) => s.fxError);
  const [manual, setManual] = useState({ currency: '', rate: '' as number | string });
  const needed = neededCurrencies(data).filter((c) => c !== rc);
  const rows = data.fxRates.filter((r) => r.base === rc).sort((a, b) => a.quote.localeCompare(b.quote));
  const missing = needed.filter((c) => !data.fx.rates[c]);
  return (
    <SectionCard
      title={`Tipos de cambio (base ${rc})`}
      description="Fuente automática: Frankfurter (tipos de referencia BCE, sin API key). Los tipos manuales tienen prioridad y no se sobrescriben."
      actions={
        <Button variant="default" onClick={async () => { const r = await refreshFx(rc, needed, true); notifyOk(`Actualizados: ${r.updated.join(', ') || 'ninguno'}`); }}>
          Actualizar ahora
        </Button>
      }
    >
      {fxError && <Warn>Error al consultar tipos de cambio: {fxError}</Warn>}
      {missing.length > 0 && <Warn>Sin tipo de cambio para: {missing.join(', ')}. Esos importes no se suman en los totales consolidados. Cargalos manualmente.</Warn>}
      <Table fz="sm" striped>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Par</Table.Th>
            <Table.Th ta="right">Tipo</Table.Th>
            <Table.Th>Fecha</Table.Th>
            <Table.Th>Fuente</Table.Th>
            <Table.Th>Obtenido</Table.Th>
            <Table.Th />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {rows.map((r) => (
            <Table.Tr key={r.pair}>
              <Table.Td>1 {r.base} = x {r.quote}</Table.Td>
              <Table.Td ta="right">{r.rate}</Table.Td>
              <Table.Td>{fmtDate(r.date)}</Table.Td>
              <Table.Td>{r.manual ? <Badge size="xs" color="grape">manual</Badge> : r.source}</Table.Td>
              <Table.Td>{fmtDateTime(r.fetchedAt)}</Table.Td>
              <Table.Td>
                <ActionIcon size="sm" variant="subtle" color="red" onClick={() => confirmDelete(`el tipo ${r.pair}`, () => deleteFx(r.pair))} aria-label="Eliminar">
                  <IconTrash size={14} />
                </ActionIcon>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      <Group mt="md" align="flex-end">
        <TextInput label="Moneda" w={100} value={manual.currency} onChange={(e) => setManual({ ...manual, currency: e.currentTarget.value.toUpperCase().slice(0, 3) })} />
        <NumberInput label={`Unidades por 1 ${rc}`} w={180} min={0} decimalScale={8} value={manual.rate} onChange={(v) => setManual({ ...manual, rate: v })} />
        <Button
          variant="default"
          onClick={async () => {
            try {
              await setManualFx(rc, manual.currency, Number(manual.rate));
              setManual({ currency: '', rate: '' });
              notifyOk('Tipo de cambio manual guardado');
            } catch (e) {
              notifyError(e);
            }
          }}
        >
          Guardar tipo manual
        </Button>
      </Group>
    </SectionCard>
  );
}

export function SettingsPage() {
  return (
    <>
      <PageHeader title="Configuración y backup" description="Todo se guarda localmente en este navegador. No hay servidor ni base de datos remota." />
      <Stack gap="md">
        <BackupSection />
        <ProvidersSection />
        <GeneralSection />
        <FxSection />
        <SectionCard title="Privacidad y limitaciones">
          <Text size="sm">
            • Las únicas conexiones salientes son a los proveedores de cotizaciones configurados (ticker + tu API key) y a Frankfurter (tipos de cambio). Ningún dato de posiciones, importes o cuentas sale del navegador.
            <br />• Las API keys gratuitas quedan accesibles para cualquier persona con acceso a este navegador/perfil. No uses claves de planes pagos con datos sensibles en equipos compartidos.
            <br />• Yahoo Finance y Stooq no permiten llamadas desde el navegador (CORS) y no se usan: requerirían un proxy/backend, que este proyecto evita deliberadamente.
            <br />• Borrar los datos del sitio en el navegador elimina toda la información: exportá backups periódicamente.
          </Text>
        </SectionCard>
      </Stack>
    </>
  );
}
