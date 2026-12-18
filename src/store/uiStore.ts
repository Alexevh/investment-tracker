import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ID } from '../domain/types';

/** Preferencias pequeñas de interfaz (localStorage). Los datos financieros viven en IndexedDB. */
interface UiState {
  brokerId: ID | null;
  accountId: ID | null;
  setFilter: (f: { brokerId?: ID | null; accountId?: ID | null }) => void;
  /** Cuentas colapsadas en los listados de posiciones por cuenta. */
  collapsedAccounts: ID[];
  toggleAccount: (id: ID) => void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      brokerId: null,
      accountId: null,
      setFilter: (f) => set((s) => ({ ...s, ...f })),
      collapsedAccounts: [],
      toggleAccount: (id) =>
        set((s) => {
          const cur = s.collapsedAccounts ?? [];
          return { collapsedAccounts: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] };
        }),
    }),
    { name: 'ui-prefs' },
  ),
);
