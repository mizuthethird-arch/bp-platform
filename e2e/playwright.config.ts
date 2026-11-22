import { defineConfig, devices } from '@playwright/test';

const caddyHost = process.env.E2E_CADDY_HOST;

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { outputFolder: 'artifacts/report', open: 'never' }]],
  outputDir: 'artifacts/traces',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: process.env.E2E_BASE_URL ?? 'https://bp.localhost',
    trace: 'retain-on-failure',
    launchOptions: { args: caddyHost ? [`--host-resolver-rules=MAP *.localhost ${caddyHost}`] : [] },
  },
});
