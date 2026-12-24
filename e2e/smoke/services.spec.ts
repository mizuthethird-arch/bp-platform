import { expect, test, type Page } from '@playwright/test';

const OWNER = { email: 'encargado@example.com', password: 'Str0ng!Pass#1', remember_device: false };
const day = new Date().toISOString().slice(0, 10);

/** One route of each service, read by the owner through Caddy and the gateway. */
const ROUTES: Record<string, string> = {
  identity: '/staff/auth/me',
  venue: '/venue',
  catalog: '/menu',
  ordering: '/pickup-slots',
  payments: '/shifts/current',
  reports: '/reports/today',
  notify: '/push/vapid-key',
  customers: '/customers',
  content: '/events',
  ops: '/feature-flags',
  inventory: '/stock',
  fiscal: '/invoices',
  growth: '/promotions',
  booking: `/reservations?date=${day}`,
  staffing: `/timeclock/entries?month=${day.slice(0, 7)}`,
  hardware: '/stations',
  channels: '/integrations',
  intel: '/fixture-feeds',
  procurement: '/purchase-orders',
};
const SERVICES = ['gateway', 'realtime', ...Object.keys(ROUTES)];

let owner: Page;

test.beforeAll(async ({ browser }) => {
  owner = await (await browser.newContext()).newPage();
  await owner.goto('/api/v1/menu');
  const status = await owner.evaluate(async (login) => {
    await fetch('/api/v1/staff/auth/csrf');
    const csrf = /__Host-bp_csrf=([^;]+)/.exec(document.cookie)?.[1] ?? '';
    const headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf };
    return (await fetch('/api/v1/staff/auth/login', { method: 'POST', headers, body: JSON.stringify(login) })).status;
  }, OWNER);
  expect(status).toBe(200);
});
test.afterAll(() => owner.context().close());

test('covers the 21 services', () => {
  expect(new Set(SERVICES).size).toBe(21);
});

for (const service of SERVICES) {
  test(`${service} is ready`, async ({ request }) => {
    expect((await request.get(`http://${service}:3000/readyz`)).status()).toBe(200);
  });
}

for (const [service, path] of Object.entries(ROUTES)) {
  test(`${service} answers ${path.split('?')[0]} through the gateway`, async () => {
    const answer = await owner.evaluate(async (url) => {
      const response = await fetch(url, { cache: 'no-store' });
      return { status: response.status, isJson: (response.headers.get('content-type') ?? '').includes('json') };
    }, `/api/v1${path}`);
    expect(answer).toEqual({ status: 200, isJson: true });
  });
}

test('realtime opens the console stream through the gateway', async () => {
  const opened = await owner.evaluate(
    () =>
      new Promise<boolean>((resolve) => {
        const socket = new WebSocket(`wss://${location.host}/api/v1/console/stream`);
        socket.onopen = () => {
          socket.close();
          resolve(true);
        };
        socket.onerror = () => resolve(false);
      }),
  );
  expect(opened).toBe(true);
});
