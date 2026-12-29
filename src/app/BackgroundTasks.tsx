import { useCallback, useEffect, useMemo, useRef } from 'react';
import { notifications } from '@mantine/notifications';
import { useData } from './DataContext';
import { neededCurrencies, trackedTickers, useValuation } from '../hooks/useAppData';
import { refreshQuotes } from '../services/quotes/quoteService';
import { refreshFx } from '../services/fx/fxService';
import { maintainSnapshots } from '../services/snapshotService';
import { evaluateWatch } from '../domain/watchlist';
import { useHubSync } from '../hub/useHubSync';

/**
 * Tareas que corren mientras la app está abierta:
 * - Refresco periódico de cotizaciones y tipos de cambio (solo con la pestaña visible).
 * - Mantenimiento de snapshots mensuales (cierre del mes anterior, actualización del actual).
 * - Resumen de actividad para Personal Hub.
 * - Notificación visual cuando una alerta de la watchlist se dispara.
 */
export function BackgroundTasks() {
  const data = useData();
  const valuation = useValuation(data, null);
  useHubSync(data, valuation?.positions.length ?? 0);
  const tickers = useMemo(() => (valuation ? trackedTickers(data, valuation) : []), [data, valuation]);
  const currencies = useMemo(() => neededCurrencies(data), [data]);
  const tickersKey = tickers.join(',');
  const curKey = currencies.join(',') + '|' + data.settings.reportingCurrency;

  const latest = useRef({ tickers, currencies, reporting: data.settings.reportingCurrency });
  latest.current = { tickers, currencies, reporting: data.settings.reportingCurrency };

  const run = useCallback(async () => {
    if (document.visibilityState !== 'visible') return;
    const { tickers: t, currencies: c, reporting } = latest.current;
    await Promise.allSettled([t.length ? refreshQuotes(t) : Promise.resolve(), refreshFx(reporting, c)]);
  }, []);

  // Al cambiar el conjunto de tickers/monedas (p.ej. nueva posición) y periódicamente.
  useEffect(() => {
    void run();
  }, [tickersKey, curKey, run]);

  useEffect(() => {
    const mins = data.settings.autoRefreshMinutes;
    if (!mins) return;
    const id = setInterval(() => void run(), mins * 60_000);
    const onVis = () => document.visibilityState === 'visible' && void run();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [data.settings.autoRefreshMinutes, run]);

  // Snapshots: debounce ante cualquier cambio de datos + chequeo horario (detecta cambio de mes).
  useEffect(() => {
    const t = setTimeout(() => void maintainSnapshots().catch((e) => console.error('snapshot', e)), 3000);
    return () => clearTimeout(t);
  }, [data.ledger, data.quotes, data.accounts, data.fxRates, data.settings.reportingCurrency]);
  useEffect(() => {
    const id = setInterval(() => void maintainSnapshots(), 60 * 60_000);
    return () => clearInterval(id);
  }, []);

  // Alertas de watchlist: notificar cuando pasan a disparadas durante la sesión.
  const triggered = useRef<Set<string> | null>(null);
  useEffect(() => {
    const now = new Set<string>();
    for (const w of data.watchlist) {
      const ev = evaluateWatch(w, data.quotes.get(w.ticker)?.price);
      if (ev.state === 'TRIGGERED') {
        now.add(w.id);
        if (triggered.current && !triggered.current.has(w.id)) {
          notifications.show({ color: 'orange', title: `Alerta ${w.ticker}`, message: `${ev.message} (${w.targetPrice} ${w.currency})`, autoClose: false });
        }
      }
    }
    triggered.current = now;
  }, [data.watchlist, data.quotes]);

  return null;
}
