import { createContext, useContext, type ReactNode } from 'react';
import { Center, Loader } from '@mantine/core';
import { useAppData, type AppData } from '../hooks/useAppData';

const Ctx = createContext<AppData | null>(null);

/** Una única suscripción reactiva a IndexedDB compartida por todas las páginas. */
export function DataProvider({ children }: { children: ReactNode }) {
  const data = useAppData();
  if (!data)
    return (
      <Center h="60vh">
        <Loader />
      </Center>
    );
  return <Ctx.Provider value={data}>{children}</Ctx.Provider>;
}

export function useData(): AppData {
  const d = useContext(Ctx);
  if (!d) throw new Error('useData fuera de DataProvider');
  return d;
}
