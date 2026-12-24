import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { lastFreePickup } from './helpers/pickup.ts';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';
const OWNER = 'encargado@example.com';
const OWNER_PIN = '4321';
const LIVE = { timeout: 2000 };

interface Answer {
  status: number;
  body: Record<string, any>;
}

interface Tv {
  page: Page;
  name: string;
  /** The text of every WebSocket frame the screen received. */
  frames: string[];
}

/** Calls the API from the page with its cookies, the CSRF token and any extra headers. */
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

async function guest(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/api/v1/menu');
  return page;
}

async function staff(browser: Browser): Promise<Page> {
  const page = await guest(browser);
  const login = await api(page, 'POST', '/staff/auth/login', { email: OWNER, password: PASSWORD, remember_device: false });
  expect(login.status).toBe(200);
  return page;
}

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

/** Pairs a new screen with the link of its code and waits for its board and live stream. */
async function openTv(browser: Browser, owner: Page): Promise<Tv> {
  const name = `TV ${randomUUID().slice(0, 6)}`;
  const issued = await api(owner, 'POST', '/devices/pairing-codes', { kind: 'display_screen', name });
  expect(issued.status).toBe(201);

  const page = await (await browser.newContext()).newPage();
  const frames: string[] = [];
  page.on('websocket', (socket) => socket.on('framereceived', ({ payload }) => frames.push(payload.toString())));
  const stream = page.waitForEvent('websocket', (socket) => socket.url().includes('/console/stream'));
  await page.goto(`/pair#code=${String(issued.body['code'])}`);
  await expect(page).toHaveURL(/\/display$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Recogida' })).toBeVisible();
  await stream;
  return { page, name, frames };
}

/** Places a guest app order of one available dish for the last free pickup slot. */
async function placeOrder(page: Page, name: string): Promise<{ id: string; label: string }> {
  const menu = await api(page, 'GET', '/menu');
  const categories = menu.body['categories'] as { items: { is_available: boolean; variants: { id: string }[] }[] }[];
  const variant = categories.flatMap((category) => category.items).find((item) => item.is_available)?.variants[0]?.id;
  const pickup = await lastFreePickup((path) => api(page, 'GET', path));
  expect(variant).toBeDefined();
  expect(pickup).toBeDefined();
  const placed = await api(
    page,
    'POST',
    '/orders',
    { items: [{ variant_id: String(variant), qty: 1 }], pickup: String(pickup), customer_name: name },
    { 'Idempotency-Key': randomUUID() },
  );
  expect(placed.status).toBe(201);
  return { id: String(placed.body['id']), label: String(placed.body['number']).replace(/^(\d+)$/, '#$1') };
}

async function move(owner: Page, id: string, to: string): Promise<void> {
  expect((await api(owner, 'POST', `/orders/${id}/status`, { to })).status).toBe(200);
}

const preparing = (tv: Page, label: string) =>
  tv.getByRole('region', { name: 'En preparación' }).getByRole('listitem').getByText(label, { exact: true });
const ready = (tv: Page, label: string) =>
  tv.getByRole('region', { name: 'Listo · pasa a por él' }).getByRole('listitem').getByText(label, { exact: true });

test.beforeEach(async ({ browser }) => {
  const owner = await staff(browser);
  expect((await api(owner, 'DELETE', '/venue/pause')).status).toBe(200);
  await owner.context().close();
});

test('an order moves through the TV live, and the customer name never reaches it', async ({ browser }) => {
  const owner = await staff(browser);
  const tv = await openTv(browser, owner);
  const name = `Pantalla ${randomUUID().slice(0, 6)}`;
  const order = await placeOrder(await guest(browser), name);

  await move(owner, order.id, 'preparing');
  await expect(preparing(tv.page, order.label)).toBeVisible(LIVE);
  expect(await tv.page.locator('body').innerText()).not.toContain(name);

  await move(owner, order.id, 'ready');
  await expect(ready(tv.page, order.label)).toBeVisible(LIVE);
  await expect(preparing(tv.page, order.label)).toHaveCount(0);
  expect(await tv.page.locator('body').innerText()).not.toContain(name);
  await tv.page.screenshot({ path: 'e2e/artifacts/tv-board.png' });

  await move(owner, order.id, 'collected');
  await expect(ready(tv.page, order.label)).toHaveCount(0, LIVE);

  const changes = tv.frames.filter((frame) => frame.includes('order.status_changed'));
  expect(changes.length).toBeGreaterThan(0);
  for (const frame of changes) expect(JSON.parse(frame).data).toEqual({});
  for (const secret of [name, order.id]) expect(tv.frames.join('\n')).not.toContain(secret);
});

test('the TV catches up after a lost connection, without a reload', async ({ browser }) => {
  const owner = await staff(browser);
  const tv = await openTv(browser, owner);
  const order = await placeOrder(await guest(browser), `Corte ${randomUUID().slice(0, 6)}`);
  await move(owner, order.id, 'preparing');
  await expect(preparing(tv.page, order.label)).toBeVisible();
  await tv.page.evaluate(() => document.documentElement.setAttribute('data-same-page', 'yes'));

  await tv.page.context().setOffline(true);
  await expect(tv.page.getByRole('alert')).toHaveText('Sin conexión. Reconectando…');
  await move(owner, order.id, 'ready');
  await expect(preparing(tv.page, order.label)).toBeVisible();

  await tv.page.context().setOffline(false);
  await expect(ready(tv.page, order.label)).toBeVisible();
  await expect(tv.page.getByRole('alert')).toHaveCount(0);
  await expect(tv.page.locator('html')).toHaveAttribute('data-same-page', 'yes');
});

test('the TV reads its numbers and nothing else, and nobody else reads them', async ({ browser }) => {
  const owner = await staff(browser);
  const tv = await openTv(browser, owner);

  const numbers = await api(tv.page, 'GET', '/display/ready');
  expect(numbers.status).toBe(200);
  expect(Object.keys(numbers.body).sort()).toEqual(['preparing', 'ready']);
  for (const path of ['/orders', '/console/orders', '/customers', '/staff']) {
    expect([401, 403], path).toContain((await api(tv.page, 'GET', path)).status);
  }

  expect((await api(owner, 'GET', '/display/ready')).status).toBe(403);
  expect((await api(await guest(browser), 'GET', '/display/ready')).status).toBe(401);
});

test('a TV the owner disconnects shows no numbers', async ({ browser }) => {
  const owner = await staff(browser);
  const tv = await openTv(browser, owner);
  const order = await placeOrder(await guest(browser), `Baja ${randomUUID().slice(0, 6)}`);
  await move(owner, order.id, 'preparing');
  await expect(preparing(tv.page, order.label)).toBeVisible();

  const listed = await api(owner, 'GET', '/devices');
  const device = (listed.body['devices'] as { id: string; name: string }[]).find((item) => item.name === tv.name);
  expect(device).toBeDefined();
  const forgotten = await api(owner, 'DELETE', `/devices/${String(device?.id)}`, undefined, await pinConfirmation(owner));
  expect(forgotten.status).toBe(204);

  await expect(tv.page.getByText('Esta pantalla no está vinculada.')).toBeVisible();
  await expect(tv.page.getByRole('listitem')).toHaveCount(0);
});
