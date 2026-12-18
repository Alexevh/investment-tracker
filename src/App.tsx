import { HashRouter, Route, Routes, Navigate } from 'react-router-dom';
import { DataProvider } from './app/DataContext';
import { Layout } from './app/Layout';
import { DashboardPage } from './pages/DashboardPage';
import { PositionsPage } from './pages/PositionsPage';
import { AccountsPage } from './pages/AccountsPage';
import { OptionsPage } from './pages/OptionsPage';
import { DividendsPage } from './pages/DividendsPage';
import { CashFlowPage } from './pages/CashFlowPage';
import { WatchlistPage } from './pages/WatchlistPage';
import { HistoryPage } from './pages/HistoryPage';
import { SettingsPage } from './pages/SettingsPage';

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
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </DataProvider>
    </HashRouter>
  );
}
