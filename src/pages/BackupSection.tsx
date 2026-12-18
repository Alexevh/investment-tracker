import { useState } from 'react';
import { Alert, Button, Checkbox, FileButton, Group, List, Modal, Stack, Text } from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconDownload, IconUpload } from '@tabler/icons-react';
import { downloadBackup, parseBackup, restoreBackup, wipeAllData, type ParseResult } from '../services/backup/backupService';
import { BACKUP_SCHEMA_VERSION } from '../services/backup/backupSchema';
import { SectionCard, notifyError, notifyOk } from '../ui/components';
import { fmtDateTime, fromNow } from '../ui/format';

export function BackupSection() {
  const [includeKeys, setIncludeKeys] = useState(false);
  const [result, setResult] = useState<(ParseResult & { fileName: string }) | null>(null);
  const [keepKeys, setKeepKeys] = useState(true);
  const [busy, setBusy] = useState(false);
  const lastBackup = localStorage.getItem('lastBackupAt');

  const onFile = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    setResult({ ...parseBackup(text), fileName: file.name });
  };

  const doImport = async () => {
    if (!result?.backup) return;
    setBusy(true);
    try {
      await restoreBackup(result.backup, { keepCurrentApiKeys: keepKeys });
      notifyOk('Backup restaurado completamente');
      setResult(null);
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SectionCard
      title="Backup completo (JSON)"
      description={`Incluye brokers, cuentas, operaciones, efectivo, opciones, dividendos, watchlist, snapshots y configuración. Esquema v${BACKUP_SCHEMA_VERSION}. Último backup: ${lastBackup ? `${fmtDateTime(lastBackup)} (${fromNow(lastBackup)})` : 'nunca'}.`}
    >
      <Group align="flex-start" gap="xl">
        <Stack gap="xs">
          <Button
            leftSection={<IconDownload size={16} />}
            onClick={async () => {
              try {
                notifyOk(`Descargado ${await downloadBackup({ includeApiKeys: includeKeys })}`);
              } catch (e) {
                notifyError(e);
              }
            }}
          >
            Exportar backup completo
          </Button>
          <Checkbox size="xs" label="Incluir API keys en el archivo" checked={includeKeys} onChange={(e) => setIncludeKeys(e.currentTarget.checked)} />
        </Stack>
        <FileButton onChange={onFile} accept="application/json,.json">
          {(props) => (
            <Button variant="default" leftSection={<IconUpload size={16} />} {...props}>
              Importar backup completo
            </Button>
          )}
        </FileButton>
        <Button
          variant="subtle"
          color="red"
          onClick={() =>
            modals.openConfirmModal({
              title: 'Borrar todos los datos',
              children: <Text size="sm">Se eliminarán TODOS los datos de este navegador (cuentas, operaciones, snapshots, configuración). Exportá un backup antes. ¿Continuar?</Text>,
              labels: { confirm: 'Borrar todo', cancel: 'Cancelar' },
              confirmProps: { color: 'red' },
              onConfirm: async () => {
                await wipeAllData();
                notifyOk('Datos eliminados');
              },
            })
          }
        >
          Borrar todos los datos
        </Button>
      </Group>

      {result && (
        <Modal opened onClose={() => setResult(null)} title={`Importar ${result.fileName}`} size="lg">
          {result.ok ? (
            <Stack>
              <Alert color="yellow" variant="light" title="Restauración completa">
                Los datos actuales de este navegador se reemplazarán por los del archivo. Si querés conservarlos, exportá un backup antes.
              </Alert>
              {result.migratedFrom && <Text size="sm">El archivo usa el esquema v{result.migratedFrom} y se migrará a v{BACKUP_SCHEMA_VERSION}.</Text>}
              <Text size="sm">
                Exportado: {fmtDateTime(result.backup!.exportedAt)} · {result.backup!.includesApiKeys ? 'incluye API keys' : 'sin API keys'}
              </Text>
              <List size="sm">
                {Object.entries(result.summary!).map(([k, n]) => (
                  <List.Item key={k}>
                    {k}: <b>{n}</b>
                  </List.Item>
                ))}
              </List>
              <Checkbox label="Conservar las API keys configuradas actualmente cuando el archivo no las trae" checked={keepKeys} onChange={(e) => setKeepKeys(e.currentTarget.checked)} />
              <Group justify="flex-end">
                <Button variant="default" onClick={() => setResult(null)}>
                  Cancelar
                </Button>
                <Button color="red" loading={busy} onClick={doImport}>
                  Reemplazar datos e importar
                </Button>
              </Group>
            </Stack>
          ) : (
            <Stack>
              <Alert color="red" title="El archivo no es válido. No se importó nada.">
                <List size="sm">
                  {result.errors.map((e) => (
                    <List.Item key={e}>{e}</List.Item>
                  ))}
                </List>
              </Alert>
              <Group justify="flex-end">
                <Button onClick={() => setResult(null)}>Cerrar</Button>
              </Group>
            </Stack>
          )}
        </Modal>
      )}
    </SectionCard>
  );
}
