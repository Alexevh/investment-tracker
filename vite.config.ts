import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' permite desplegar el build como sitio estático en cualquier subruta.
export default defineConfig({
  base: './',
  plugins: [react()],
  // El chunk base (React + Mantine + Dexie) ronda 690 kB; las páginas y Recharts se cargan bajo demanda.
  build: { chunkSizeWarningLimit: 800 },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
} as never);
