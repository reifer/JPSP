import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'mock-virtual-pwa-register',
      resolveId(id) {
        if (id === 'virtual:pwa-register') return '\0virtual:pwa-register';
      },
      load(id) {
        if (id === '\0virtual:pwa-register') {
          return 'export function registerSW() { return async () => {}; }';
        }
      },
    },
  ],
  test: {
    environment: 'jsdom',
    testTimeout: 15000,
    include: ['src/**/*.spec.{ts,tsx}'],
  },
});
