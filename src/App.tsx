import { lazy, type ComponentType } from 'react';
import { HashRouter, Route, Routes, Navigate } from 'react-router-dom';
import { DataProvider } from './app/DataContext';
import { Layout } from './app/Layout';

/** Carga diferida por página para reducir el bundle inicial. */
const page = <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) => lazy(() => load().then((m) => ({ default: m[name] })));
const DashboardPage = page(() => import('./pages/DashboardPage'), 'DashboardPage');
const PositionsPage = page(() => import('./pages/PositionsPage'), 'PositionsPage');
const AccountsPage = page(() => import('./pages/AccountsPage'), 'AccountsPage');
const OptionsPage = page(() => import('./pages/OptionsPage'), 'OptionsPage');
const DividendsPage = page(() => import('./pages/DividendsPage'), 'DividendsPage');
const CashFlowPage = page(() => import('./pages/CashFlowPage'), 'CashFlowPage');
const WatchlistPage = page(() => import('./pages/WatchlistPage'), 'WatchlistPage');
const HistoryPage = page(() => import('./pages/HistoryPage'), 'HistoryPage');
const SettingsPage = page(() => import('./pages/SettingsPage'), 'SettingsPage');
const DisclaimerPage = page(() => import('./pages/DisclaimerPage'), 'DisclaimerPage');

/** HashRouter: funciona en cualquier hosting estático sin reglas de reescritura. */
export function App() {
  return (
    <HashRouter>
      <DataProvider>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<DashboardPage />} />
              <Route path="positions" element={<PositionsPage />} />
              <Route path="accounts" element={<AccountsPage />} />
              <Route path="options" element={<OptionsPage />} />
              <Route path="dividends" element={<DividendsPage />} />
              <Route path="cashflow" element={<CashFlowPage />} />
              <Route path="watchlist" element={<WatchlistPage />} />
              <Route path="history" element={<HistoryPage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="disclaimer" element={<DisclaimerPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
      </DataProvider>
    </HashRouter>
  );
}
