import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ID } from '../domain/types';

/** Preferencias pequeñas de interfaz (localStorage). Los datos financieros viven en IndexedDB. */
interface UiState {
  brokerId: ID | null;
  accountId: ID | null;
  setFilter: (f: { brokerId?: ID | null; accountId?: ID | null }) => void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      brokerId: null,
      accountId: null,
      setFilter: (f) => set((s) => ({ ...s, ...f })),
    }),
    { name: 'ui-prefs' },
  ),
);
