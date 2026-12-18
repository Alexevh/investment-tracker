import { create } from 'zustand';

export interface QuoteError {
  ticker: string;
  message: string;
  at: string;
}

interface QuoteStatusState {
  refreshing: boolean;
  progress: { done: number; total: number } | null;
  lastRunAt: string | null;
  /** Último error por ticker (se limpia al obtener la cotización). */
  errors: Record<string, QuoteError>;
  /** Estado de cada proveedor en la sesión. */
  providerStatus: Record<string, { ok: boolean; message?: string; until?: number }>;
  fxError: string | null;
  set: (p: Partial<Omit<QuoteStatusState, 'set'>>) => void;
}

export const useQuoteStatus = create<QuoteStatusState>((set) => ({
  refreshing: false,
  progress: null,
  lastRunAt: null,
  errors: {},
  providerStatus: {},
  fxError: null,
  set: (p) => set(p),
}));
