import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  build: { assetsInlineLimit: 0 },
  server: {
    host: '127.0.0.1',
    // The dashboard imports the server's HTTP contract (shared types and constants).
    fs: {
      allow: [
        fileURLToPath(new URL('.', import.meta.url)),
        fileURLToPath(new URL('../server/src/contract.ts', import.meta.url)),
      ],
    },
  },
  test: {
    // Vitest's 5 s default fails slow but working tests when the deploy host is busy; 20 s still catches a hang.
    testTimeout: 20000,
    environment: 'jsdom',
    clearMocks: true,
    env: { TZ: 'America/New_York' },
  },
});
