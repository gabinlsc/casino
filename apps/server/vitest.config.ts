import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Les tests d'intégration repartent d'une base vide (DROP SCHEMA) : ils ne tournent pas en parallèle.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 30_000,
    // En CI (avec Postgres et Redis, donc les tests d'intégration), la couverture ne doit pas reculer.
    coverage: {
      enabled: process.env['CI'] === 'true',
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: [
        'src/**/*.test.ts',
        'src/cli/**',
        'src/index.ts',
        'src/test-helpers.ts',
        'src/test-http.ts',
      ],
      reporter: ['text-summary'],
      thresholds: { statements: 90, branches: 80, functions: 90, lines: 92 },
    },
  },
});
