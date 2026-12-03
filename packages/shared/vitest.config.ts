import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Simulations de milliers de donnes : lentes sous couverture sur les machines de CI.
    testTimeout: 60_000,
    // Règles de jeu, économie et tirages : fonctions pures, quasi entièrement couvertes.
    coverage: {
      enabled: process.env['CI'] === 'true',
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/index.ts'],
      reporter: ['text-summary'],
      thresholds: { statements: 97, branches: 92, functions: 97, lines: 98 },
    },
  },
});
