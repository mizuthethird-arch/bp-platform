import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';
const OWNER = 'encargado@example.com';
const KITCHEN = 'cocina@example.com';
const OWNER_PIN = '4321';
/** The panel shows its sign-in animation (about 4 s) before it opens the dashboard. */
const SIGN_IN_TIMEOUT = 15_000;

interface Answer {
  status: number;
  body: { error?: { code?: string }; roles?: { id: string; key: string; permissions: string[] }[] };
}

/** Calls the API from the page, with its cookies and CSRF token. */
function api(page: Page, method: string, path: string, body?: object, extra: Record<string, string> = {}): Promise<Answer> {
  return page.evaluate(
    async ([verb, url, json, more]) => {
      const csrf = () => document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      if (csrf() === '') await fetch('/api/v1/staff/auth/csrf');
      const response = await fetch(`/api/v1${url}`, {
        method: verb,
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf(), ...more },
        body: json || null,
      });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    [method, path, body ? JSON.stringify(body) : '', extra] as const,
  );
}

/** The header that proves the owner just typed the PIN, which sensitive changes ask for. */
async function pinConfirmation(page: Page): Promise<Record<string, string>> {
  const proof = await page.evaluate(async (pin) => {
    const csrf = document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
    const headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf };
    const response = await fetch('/api/v1/staff/auth/confirm-pin', { method: 'POST', headers, body: JSON.stringify({ pin }) });
    return response.headers.get('X-Pin-Confirmation');
  }, OWNER_PIN);
  expect(proof).not.toBeNull();
  return { 'X-Pin-Confirmation': String(proof) };
}

/** A new browser signed in through the API. */
async function signedIn(browser: Browser, email = OWNER, remember = false): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/');
  const login = await api(page, 'POST', '/staff/auth/login', { email, password: PASSWORD, remember_device: remember });
  expect(login.status).toBe(200);
  return page;
}

/** Opens Resumen and waits until the live feed is connected. */
async function openResumen(page: Page): Promise<void> {
  const feed = page.waitForEvent('websocket', { timeout: SIGN_IN_TIMEOUT });
  await page.goto('/dashboard');
  await feed;
}

const openBadge = (page: Page) => page.getByText('PEDIDOS ABIERTOS').first();
const pausedBadge = (page: Page) => page.getByText(/PEDIDOS PAUSADOS/).first();
const pauseButton = (page: Page) => page.getByRole('button', { name: 'Pausar pedidos' }).first();
const resumeButton = (page: Page) => page.getByRole('button', { name: 'Reanudar pedidos' }).first();

test('the owner signs in and sees the open badge and the two groups of hours', async ({ page }) => {
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Continuar con correo' }).click();
  await page.getByLabel('Correo electrónico').fill(OWNER);
  await page.getByLabel('Contraseña', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: SIGN_IN_TIMEOUT });
  expect((await api(page, 'DELETE', '/venue/pause')).status).toBe(200);
  await page.reload();

  await expect(openBadge(page)).toBeVisible();
  await expect(page.getByText('Lun–Jue').first()).toBeVisible();
  await expect(page.getByText('12:00–00:00').first()).toBeVisible();
  await expect(page.getByText('Vie–Dom').first()).toBeVisible();
  await expect(page.getByText('12:00–02:00').first()).toBeVisible();
  await expect(page.getByText(/^\d+ minutos$/).first()).toBeVisible();
});

test('a 15 minute pause reaches a second browser within 1 s, survives a reload and resumes', async ({ browser }) => {
  const first = await signedIn(browser);
  const second = await signedIn(browser);
  expect((await api(first, 'DELETE', '/venue/pause')).status).toBe(200);
  await openResumen(first);
  await openResumen(second);
  await expect(openBadge(second)).toBeVisible();

  await pauseButton(first).click();
  const saved = first.waitForResponse((res) => res.url().endsWith('/venue/pause') && res.request().method() === 'POST');
  await first.getByRole('dialog').getByRole('button', { name: '15 min' }).click();
  expect((await saved).status()).toBe(200);
  await expect(pausedBadge(second)).toBeVisible({ timeout: 1000 });

  await first.reload();
  await expect(pausedBadge(first)).toBeVisible();
  await resumeButton(first).click();
  await expect(openBadge(second)).toBeVisible({ timeout: 2000 });
});

test('a kitchen user has no pause control and is refused by the API', async ({ browser }) => {
  const owner = await signedIn(browser);
  const listed = await api(owner, 'GET', '/roles');
  const kitchen = listed.body.roles?.find((role) => role.key === 'kitchen');
  expect(kitchen).toBeDefined();
  const granted = kitchen?.permissions ?? [];
  const replace = async (permissions: string[]) =>
    api(owner, 'PUT', `/roles/${String(kitchen?.id)}/permissions`, { permissions }, await pinConfirmation(owner));

  /** By default the kitchen may not pause. A venue may have granted it, so the default is set for this test. */
  const hadPause = granted.includes('orders.pause');
  if (hadPause) expect((await replace(granted.filter((key) => key !== 'orders.pause'))).status).toBe(200);
  try {
    const cook = await signedIn(browser, KITCHEN);
    await openResumen(cook);
    await expect(openBadge(cook).or(pausedBadge(cook))).toBeVisible();
    await expect(pauseButton(cook)).toHaveCount(0);
    await expect(resumeButton(cook)).toHaveCount(0);
    const refused = await api(cook, 'POST', '/venue/pause', { duration: '15m' });
    expect(refused.status).toBe(403);
    expect(refused.body.error?.code).toBe('forbidden');
  } finally {
    if (hadPause) expect((await replace(granted)).status).toBe(200);
  }
});

test('revoking the console tablet closes its feed and refuses its old cookie at once', async ({ browser }) => {
  const tablet = await signedIn(browser, OWNER, true);
  const owner = await signedIn(browser);
  const access = (await tablet.context().cookies()).find((cookie) => cookie.name === '__Host-bp_s_at');
  const claims = JSON.parse(Buffer.from(String(access?.value.split('.')[1]), 'base64url').toString()) as { dev: string };

  await tablet.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const socket = new WebSocket(`wss://${location.host}/api/v1/console/stream`);
        (window as unknown as { feedClosed: Promise<number> }).feedClosed = new Promise((done) => {
          socket.onclose = (event) => done(event.code);
        });
        socket.onopen = () => resolve();
        socket.onerror = () => reject(new Error('the feed did not open'));
      }),
  );

  /** Served by bp-venue and by the monolith. Neither looks the session up in identity. */
  const served = ['/venue/status', '/orders'];
  for (const path of served) expect((await api(tablet, 'GET', path)).status).toBe(200);

  const unconfirmed = await api(owner, 'DELETE', `/devices/${claims.dev}`);
  expect(unconfirmed.status).toBe(403);
  expect(unconfirmed.body.error?.code).toBe('pin_required');
  const confirmed = await api(owner, 'DELETE', `/devices/${claims.dev}`, undefined, await pinConfirmation(owner));
  expect(confirmed.status).toBe(204);
  for (const path of served) {
    const refused = await api(tablet, 'GET', path);
    expect(refused.status).toBe(401);
    expect(refused.body.error?.code).toBe('session_expired');
  }
  expect(await tablet.evaluate(() => (window as unknown as { feedClosed: Promise<number> }).feedClosed)).toBe(4401);
  const next = await api(tablet, 'GET', '/staff/auth/me');
  expect(next.status).toBe(401);
  expect(next.body.error?.code).toBe('session_expired');
});
