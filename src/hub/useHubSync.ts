import { useEffect } from 'react';
import { todayISO } from '../domain/dates';
import type { AppData } from '../hooks/useAppData';
import { downloadBackup, publishBackupToHub } from '../services/backup/backupService';
import { offerHubBackup, scheduleHubSync } from './hub-client';
import { HUB_APP_ID, hubSummary } from './summary';

/** Mantiene al día el resumen en Personal Hub. Si el hub no está, no pasa nada. */
export function useHubSync(data: AppData, positions: number): void {
  const watchlist = data.watchlist.length;
  useEffect(() => {
    scheduleHubSync(() => hubSummary(data.ledger, { positions, watchlist }, { goals: data.settings.incomeGoals, fx: data.fx, today: todayISO() }));
  }, [data.ledger, data.settings.incomeGoals, data.fx, positions, watchlist]);

  useEffect(() => {
    publishBackupToHub(localStorage.getItem('lastBackupAt'));
    // Un respaldo pedido desde el hub nunca incluye las API keys.
    return offerHubBackup(HUB_APP_ID, () => void downloadBackup({ includeApiKeys: false }).catch((e) => console.error(e)));
  }, []);
}
