import { db } from '../../db/db';
import { getSettings, mergeSettings } from '../../db/repositories';
import { validateTradeSequences } from '../../domain/ledger';
import { nowISO } from '../../domain/dates';
import type { AppSettings } from '../../domain/types';
import { publishHubBackup } from '../../hub/hub-client';
import { HUB_APP_ID } from '../../hub/summary';
import { BACKUP_APP_ID, BACKUP_SCHEMA_VERSION, MIGRATIONS, backupSchema, type BackupFile } from './backupSchema';

/**
 * Exportación / importación completa en un único JSON. Todo ocurre en el navegador:
 * el archivo se genera y se lee localmente, sin servicios cloud.
 */

export async function exportBackup(opts: { includeApiKeys: boolean }): Promise<BackupFile> {
  const [brokers, accounts, instruments, trades, cashMovements, dividends, options, watchlist, snapshots, quotes, fxRates, settings, fundamentals] = await Promise.all([
    db.brokers.toArray(),
    db.accounts.toArray(),
    db.instruments.toArray(),
    db.trades.toArray(),
    db.cashMovements.toArray(),
    db.dividends.toArray(),
    db.options.toArray(),
    db.watchlist.toArray(),
    db.snapshots.toArray(),
    db.quotes.toArray(),
    db.fxRates.toArray(),
    getSettings(),
    db.fundamentals.toArray(),
  ]);
  const s: AppSettings = opts.includeApiKeys ? settings : { ...settings, providers: settings.providers.map((p) => ({ ...p, apiKey: '' })) };
  return {
    app: BACKUP_APP_ID,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: nowISO(),
    includesApiKeys: opts.includeApiKeys,
    data: { brokers, accounts, instruments, trades, cashMovements, dividends, options, watchlist, fundamentals, snapshots, settings: s, quotes, fxRates },
  } as BackupFile;
}

export async function downloadBackup(opts: { includeApiKeys: boolean }): Promise<string> {
  const backup = await exportBackup(opts);
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const name = `portfolio-backup-${backup.exportedAt.slice(0, 19).replace(/[:T]/g, '-')}.json`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  localStorage.setItem('lastBackupAt', backup.exportedAt);
  publishBackupToHub(backup.exportedAt, name);
  return name;
}

/** Deja constancia del respaldo en Personal Hub (solo fecha y nombre; el archivo no pasa por ahí). */
export function publishBackupToHub(at: string | null, fileName?: string): void {
  if (at) void publishHubBackup(HUB_APP_ID, { id: at, date: at, format: BACKUP_APP_ID, formatVersion: String(BACKUP_SCHEMA_VERSION), fileName });
}

export interface ParseResult {
  ok: boolean;
  errors: string[];
  backup?: BackupFile;
  summary?: Record<string, number>;
  migratedFrom?: number;
}

/** Valida formato, versión de esquema, tipos e integridad referencial. No escribe nada. */
export function parseBackup(text: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, errors: ['El archivo no es un JSON válido.'] };
  }
  if (!raw || typeof raw !== 'object') return { ok: false, errors: ['Formato no reconocido.'] };
  let obj = raw as Record<string, unknown>;
  if (obj.app !== BACKUP_APP_ID) return { ok: false, errors: [`El archivo no es un backup de esta aplicación (app = ${String(obj.app)}).`] };
  const version = obj.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return { ok: false, errors: ['Versión de esquema ausente o inválida.'] };
  if (version > BACKUP_SCHEMA_VERSION) {
    return { ok: false, errors: [`El backup usa la versión de esquema ${version}, más nueva que la soportada (${BACKUP_SCHEMA_VERSION}). Actualizá la aplicación.`] };
  }
  let v = version;
  while (v < BACKUP_SCHEMA_VERSION) {
    const m = MIGRATIONS[v];
    if (!m) return { ok: false, errors: [`No existe migración desde la versión ${v}.`] };
    obj = m(obj);
    v++;
  }

  const parsed = backupSchema.safeParse(obj);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.slice(0, 20).map((i) => `${i.path.join('.')}: ${i.message}`),
    };
  }
  const b = parsed.data;
  const d = b.data;
  const errors: string[] = [];

  const uniq = (name: string, ids: string[]) => {
    const seen = new Set<string>();
    for (const x of ids) {
      if (seen.has(x)) errors.push(`${name}: id duplicado ${x}`);
      seen.add(x);
    }
    return seen;
  };
  const brokerIds = uniq('brokers', d.brokers.map((x) => x.id));
  const accountIds = uniq('accounts', d.accounts.map((x) => x.id));
  const tradeIds = uniq('trades', d.trades.map((x) => x.id));
  const optionIds = uniq('options', d.options.map((x) => x.id));
  uniq('cashMovements', d.cashMovements.map((x) => x.id));
  uniq('dividends', d.dividends.map((x) => x.id));
  uniq('watchlist', d.watchlist.map((x) => x.id));
  uniq('snapshots', d.snapshots.map((x) => x.id));
  uniq('instruments', d.instruments.map((x) => x.ticker));

  for (const a of d.accounts) if (!brokerIds.has(a.brokerId)) errors.push(`Cuenta ${a.name}: broker inexistente ${a.brokerId}`);
  const checkAcc = (what: string, list: { id: string; accountId: string }[]) => {
    for (const x of list) if (!accountIds.has(x.accountId)) errors.push(`${what} ${x.id}: cuenta inexistente ${x.accountId}`);
  };
  checkAcc('Operación', d.trades);
  checkAcc('Movimiento de efectivo', d.cashMovements);
  checkAcc('Dividendo', d.dividends);
  checkAcc('Opción', d.options);
  for (const o of d.options) {
    if (o.status === 'ASSIGNED' && (!o.assignmentTradeId || !tradeIds.has(o.assignmentTradeId))) errors.push(`Opción ${o.underlying} ${o.strike}: asignada sin operación de acciones vinculada`);
    if (o.status !== 'OPEN' && !o.closeDate) errors.push(`Opción ${o.underlying} ${o.strike}: falta fecha de cierre`);
    if (o.expirationDate < o.openDate) errors.push(`Opción ${o.underlying} ${o.strike}: vencimiento anterior a la apertura`);
  }
  for (const t of d.trades) if (t.origin && !optionIds.has(t.origin.optionId)) errors.push(`Operación ${t.ticker} ${t.date}: opción de origen inexistente`);
  errors.push(...validateTradeSequences(d.trades as never));

  if (errors.length) return { ok: false, errors: errors.slice(0, 30) };
  return {
    ok: true,
    errors: [],
    backup: b,
    migratedFrom: version !== BACKUP_SCHEMA_VERSION ? version : undefined,
    summary: {
      Brokers: d.brokers.length,
      Cuentas: d.accounts.length,
      'Operaciones de acciones': d.trades.length,
      'Movimientos de efectivo': d.cashMovements.length,
      Dividendos: d.dividends.length,
      Opciones: d.options.length,
      Watchlist: d.watchlist.length,
      'Datos fundamentales': d.fundamentals.length,
      Snapshots: d.snapshots.length,
    },
  };
}

/**
 * Reemplaza TODOS los datos locales por los del backup, de forma atómica:
 * si algo falla, la transacción se revierte y los datos actuales quedan intactos.
 */
export async function restoreBackup(b: BackupFile, opts: { keepCurrentApiKeys: boolean }): Promise<void> {
  const current = await getSettings();
  let settings = mergeSettings(b.data.settings as AppSettings);
  if (opts.keepCurrentApiKeys) {
    settings = { ...settings, providers: settings.providers.map((p) => ({ ...p, apiKey: p.apiKey || current.providers.find((c) => c.id === p.id)?.apiKey || '' })) };
  }
  const d = b.data;
  await db.transaction('rw', db.tables, async () => {
    await Promise.all(db.tables.map((t) => t.clear()));
    await db.brokers.bulkAdd(d.brokers);
    await db.accounts.bulkAdd(d.accounts);
    await db.instruments.bulkAdd(d.instruments);
    await db.trades.bulkAdd(d.trades as never);
    await db.cashMovements.bulkAdd(d.cashMovements);
    await db.dividends.bulkAdd(d.dividends);
    await db.options.bulkAdd(d.options as never);
    await db.watchlist.bulkAdd(d.watchlist);
    await db.fundamentals.bulkAdd(d.fundamentals as never);
    await db.snapshots.bulkAdd(d.snapshots as never);
    await db.quotes.bulkAdd(d.quotes as never);
    await db.fxRates.bulkAdd(d.fxRates);
    await db.settings.put({ key: 'app', value: settings });
  });
}

export async function wipeAllData(): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    await Promise.all(db.tables.map((t) => t.clear()));
  });
}
