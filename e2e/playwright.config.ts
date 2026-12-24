import { defineConfig, devices } from '@playwright/test';

const caddyHost = process.env.E2E_CADDY_HOST;

/** The specs that need a service of the full profile: fiscal, growth, booking, staffing, hardware, channels, intel or procurement. */
const FULL = [
  'channels',
  'customer-erasure',
  'fiscal',
  'intel-procurement',
  'intel-procurement-panel',
  'loyalty',
  'modifiers',
  'order-rating',
  'part1-group3',
  'part1-group5',
  'part1-group5-panel',
  'playbooks',
  'print-comanda',
  'promo-codes',
  'public-account',
  'public-details',
  'shopping-list',
  'table-qr',
  'timeclock',
].map((name) => `${name}.spec.ts`);

export default defineConfig({
  testDir: '.',
  projects: [
    { name: 'core', testMatch: '*.spec.ts', testIgnore: [...FULL, 'smoke/**'] },
    { name: 'full', testMatch: [...FULL, 'smoke/*.spec.ts'] },
  ],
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
