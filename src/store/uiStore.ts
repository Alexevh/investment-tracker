import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ID } from '../domain/types';
import type { WatchZone } from '../domain/watchlist';

/** Vista de la watchlist: lista única, o grupos según el objetivo propio o el del análisis. */
export type WatchView = 'list' | 'target' | 'analysis';

/** Preferencias pequeñas de interfaz (localStorage). Los datos financieros viven en IndexedDB. */
interface UiState {
  brokerId: ID | null;
  accountId: ID | null;
  setFilter: (f: { brokerId?: ID | null; accountId?: ID | null }) => void;
  /** Cuentas colapsadas en los listados de posiciones por cuenta. */
  collapsedAccounts: ID[];
  toggleAccount: (id: ID) => void;
  watchView: WatchView;
  setWatchView: (v: WatchView) => void;
  /** Grupos colapsados de la watchlist. */
  collapsedZones: WatchZone[];
  toggleZone: (z: WatchZone) => void;
  /** Hasta qué % del objetivo se considera "cerca" en la watchlist. */
  watchNearPct: number;
  setWatchNearPct: (pct: number) => void;
  /** Último modo usado para la retención de dividendos (importe o % del bruto). */
  withholding: { mode: 'amount' | 'pct'; pct: number };
  setWithholding: (w: { mode: 'amount' | 'pct'; pct: number }) => void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      brokerId: null,
      accountId: null,
      setFilter: (f) => set((s) => ({ ...s, ...f })),
      collapsedAccounts: [],
      watchView: 'target',
      setWatchView: (watchView) => set({ watchView }),
      collapsedZones: [],
      toggleZone: (z) => set((s) => ({ collapsedZones: s.collapsedZones.includes(z) ? s.collapsedZones.filter((x) => x !== z) : [...s.collapsedZones, z] })),
      watchNearPct: 10,
      setWatchNearPct: (watchNearPct) => set({ watchNearPct }),
      withholding: { mode: 'amount', pct: 30 },
      setWithholding: (withholding) => set({ withholding }),
      toggleAccount: (id) =>
        set((s) => {
          const cur = s.collapsedAccounts ?? [];
          return { collapsedAccounts: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] };
        }),
    }),
    { name: 'ui-prefs' },
  ),
);
