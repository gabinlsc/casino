import { defineConfig, devices } from '@playwright/test';

/**
 * Tests de bout en bout : la vraie pile (serveur, site Next en production, proxy même origine) sur une base vide.
 * Lancement : `pnpm build && pnpm e2e` avec E2E_DATABASE_URL et E2E_REDIS_URL (bases VIDÉES).
 * Chaque spec tourne sur ordinateur ET sur téléphone.
 */
export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:8080',
    locale: 'fr-FR',
    trace: 'off',
    ...(process.env.PW_CHROMIUM
      ? { launchOptions: { executablePath: process.env.PW_CHROMIUM } }
      : {}),
  },
  projects: [
    {
      name: 'ordinateur',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 860 } },
    },
    { name: 'telephone', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'bash e2e/start.sh',
    url: 'http://localhost:8080/api/health',
    timeout: 120_000,
    reuseExistingServer: false,
    stdout: 'pipe',
  },
});
