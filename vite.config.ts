import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' permite desplegar el build como sitio estático en cualquier subruta.
export default defineConfig({
  base: './',
  plugins: [react()],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
} as never);
