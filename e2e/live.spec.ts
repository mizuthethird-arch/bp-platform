import { expect, test, type Browser, type Page } from '@playwright/test';

const OWNER = { email: 'encargado@example.com', password: 'Str0ng!Pass#1' };
/** The panel shows its sign-in animation (about 4 s) before it opens the dashboard. */
const SIGN_IN_TIMEOUT = 15_000;

/** Signs in through the API from a new browser and opens the dashboard. */
async function signedIn(browser: Browser, remember = false): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/');
  const status = await page.evaluate(
    async ([body]) => {
      await fetch('/api/v1/staff/auth/csrf');
      const csrf = document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      const headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf };
      return (await fetch('/api/v1/staff/auth/login', { method: 'POST', headers, body })).status;
    },
    [JSON.stringify({ ...OWNER, remember_device: remember })],
  );
  expect(status).toBe(200);
  return page;
}

test('a pause made in one browser shows in a second one without a reload', async ({ browser }) => {
  const first = await signedIn(browser);
  const second = await signedIn(browser);
  const feed = second.waitForEvent('websocket', { timeout: SIGN_IN_TIMEOUT });
  await first.goto('/dashboard');
  await second.goto('/dashboard');
  await feed;

  const resume = first.getByRole('button', { name: 'Reanudar pedidos' }).first();
  const open = second.getByText('PEDIDOS ABIERTOS').first();
  const paused = second.getByText(/PEDIDOS PAUSADOS/).first();
  const pause = first.getByRole('button', { name: 'Pausar pedidos' }).first();
  await expect(pause.or(resume)).toBeVisible({ timeout: SIGN_IN_TIMEOUT });
  if (await resume.isVisible()) await resume.click();
  await expect(open).toBeVisible();

  await pause.click();
  await first.getByRole('dialog').getByRole('button', { name: '15 min' }).click();
  await expect(paused).toBeVisible({ timeout: 2000 });
  await resume.click();
  await expect(open).toBeVisible({ timeout: 2000 });
});

test('revoking a device closes its console feed with 4401', async ({ browser }) => {
  const tablet = await signedIn(browser, true);
  const owner = await signedIn(browser);
  const access = (await tablet.context().cookies()).find((cookie) => cookie.name === '__Host-bp_s_at');
  const claims = JSON.parse(Buffer.from(String(access?.value.split('.')[1]), 'base64url').toString()) as { dev: string };

  await tablet.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const socket = new WebSocket(`wss://${location.host}/api/v1/console/stream`);
        (window as unknown as { closed4401: Promise<number> }).closed4401 = new Promise((done) => {
          socket.onclose = (event) => done(event.code);
        });
        socket.onopen = () => resolve();
        socket.onerror = () => reject(new Error('the feed did not open'));
      }),
  );

  const revoked = await owner.evaluate(async (id) => {
    const csrf = document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
    return (await fetch(`/api/v1/devices/${id}`, { method: 'DELETE', headers: { 'X-CSRF-Token': csrf } })).status;
  }, claims.dev);
  expect(revoked).toBe(204);
  const code = await tablet.evaluate(() => (window as unknown as { closed4401: Promise<number> }).closed4401);
  expect(code).toBe(4401);
});
