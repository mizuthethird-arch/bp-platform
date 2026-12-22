import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { lastFreePickup } from './helpers/pickup.ts';
import { closeContexts } from './helpers/close-contexts.ts';
import { openConsole } from './helpers/console.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';
const OWNER = 'encargado@example.com';

interface Answer {
  status: number;
  body: Record<string, unknown>;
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

/** Places a guest app order of one available dish for the last free pickup slot of today. */
async function placeOrder(page: Page, name: string): Promise<{ id: string; number: string }> {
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
  return { id: String(placed.body['id']), number: String(placed.body['number']) };
}

test.beforeEach(async ({ browser }) => {
  const owner = await staff(browser);
  expect((await api(owner, 'DELETE', '/venue/pause')).status).toBe(200);
  await owner.context().close();
});

test('a new app order appears live on /console and staff move it to collected with one tap each', async ({ browser }) => {
  const owner = await staff(browser);
  await owner.goto('/console');
  const nuevos = owner.getByRole('region', { name: 'Nuevos' });
  await expect(nuevos).toBeVisible();
  await expect(owner.getByText('En línea')).toBeVisible();

  const customer = await guest(browser);
  const name = `Consola ${randomUUID().slice(0, 6)}`;
  const order = await placeOrder(customer, name);
  const card = owner.getByRole('article').filter({ hasText: name });

  await expect(nuevos.getByRole('article').filter({ hasText: name })).toBeVisible({ timeout: 5000 });
  await owner.screenshot({ path: 'e2e/artifacts/console-board.png' });

  await card.getByRole('button', { name: /^Empezar a preparar/ }).click();
  await expect(owner.getByRole('region', { name: 'Preparando' }).getByRole('article').filter({ hasText: name })).toBeVisible();
  await card.getByRole('button', { name: /^Marcar listo/ }).click();
  await expect(owner.getByRole('region', { name: 'Listos' }).getByRole('article').filter({ hasText: name })).toBeVisible();
  await card.getByRole('button', { name: /^Entregado/ }).click();
  await expect(card).toHaveCount(0);

  await expect
    .poll(async () => (await api(owner, 'GET', `/orders/${order.id}`)).body['status'], { timeout: 5000 })
    .toBe('collected');
});

test('a move from another device reaches the console without a reload', async ({ browser }) => {
  const owner = await staff(browser);
  await owner.goto('/console');
  const customer = await guest(browser);
  const name = `Otro ${randomUUID().slice(0, 6)}`;
  const order = await placeOrder(customer, name);
  await expect(owner.getByRole('article').filter({ hasText: name })).toBeVisible({ timeout: 5000 });

  const other = await staff(browser);
  expect((await api(other, 'POST', `/orders/${order.id}/status`, { to: 'preparing' })).status).toBe(200);

  await expect(
    owner.getByRole('region', { name: 'Preparando' }).getByRole('article').filter({ hasText: name }),
  ).toBeVisible({ timeout: 5000 });
});

test('the paused banner follows venue.status live', async ({ browser }) => {
  const owner = await staff(browser);
  await openConsole(owner);
  await expect(owner.getByText('Aceptando pedidos')).toBeVisible();

  expect((await api(owner, 'POST', '/venue/pause', { duration: '15m' })).status).toBeLessThan(300);
  await expect(owner.getByText(/^Pedidos online en pausa/)).toBeVisible({ timeout: 5000 });

  expect((await api(owner, 'DELETE', '/venue/pause')).status).toBe(200);
  await expect(owner.getByText(/^Pedidos online en pausa/)).toHaveCount(0, { timeout: 5000 });
});
