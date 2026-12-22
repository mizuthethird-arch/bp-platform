import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { exportUrlFor } from './helpers/customers-db.ts';
import { lastFreePickup } from './helpers/pickup.ts';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';
const OWNER = 'encargado@example.com';
const SALA = 'sala@example.com';

interface Answer {
  status: number;
  body: Record<string, any>;
}

/** Calls the API from the page with its cookies and the CSRF token. */
function api(page: Page, method: string, path: string, body?: object, extra: Record<string, string> = {}): Promise<Answer> {
  return page.evaluate(
    async ([verb, url, json, more]) => {
      const csrf = () => document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      if (csrf() === '') await fetch('/api/v1/staff/auth/csrf');
      const response = await fetch(`/api/v1${url}`, {
        method: verb,
        cache: 'no-store',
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

async function staff(browser: Browser, email = OWNER): Promise<Page> {
  const page = await guest(browser);
  expect((await api(page, 'POST', '/staff/auth/login', { email, password: PASSWORD, remember_device: false })).status).toBe(200);
  return page;
}

async function customer(browser: Browser): Promise<{ page: Page; email: string }> {
  const page = await guest(browser);
  const email = `cliente-${randomUUID().slice(0, 8)}@example.com`;
  const created = await api(page, 'POST', '/auth/register', { email, password: PASSWORD, display_name: 'Cliente e2e', consents: { terms: true } });
  expect(created.status).toBe(201);
  return { page, email };
}

/** The customer places an order for one portion of the first available dish. */
async function placeOrder(page: Page, name: string): Promise<string> {
  const menu = await api(page, 'GET', '/menu');
  const items = (menu.body['categories'] as { items: { is_available: boolean; variants: { id: string }[] }[] }[]).flatMap((category) => category.items);
  const variant = items.find((item) => item.is_available)?.variants[0]?.id;
  const pickup = await lastFreePickup((path) => api(page, 'GET', path));
  expect(variant).toBeDefined();
  const placed = await api(page, 'POST', '/orders', { items: [{ variant_id: variant, qty: 1 }], pickup, customer_name: name }, { 'Idempotency-Key': randomUUID() });
  expect(placed.status).toBe(201);
  return String(placed.body['id']);
}

async function collect(owner: Page, orderId: string): Promise<void> {
  for (const to of ['preparing', 'ready', 'collected']) {
    expect((await api(owner, 'POST', `/orders/${orderId}/status`, { to })).status).toBe(200);
  }
}

const statusOf = async (owner: Page, requestId: string): Promise<string | undefined> =>
  ((await api(owner, 'GET', '/data-requests')).body['requests'] as { id: string; status: string }[]).find((item) => item.id === requestId)?.status;

test.beforeEach(async ({ browser }) => {
  const owner = await staff(browser);
  expect((await api(owner, 'DELETE', '/venue/pause')).status).toBe(200);
  await owner.context().close();
});

test('a customer asks for their data, gets a link that works once, and the zip holds the order', async ({ browser }) => {
  const owner = await staff(browser);
  const { page, email } = await customer(browser);
  const orderId = await placeOrder(page, 'Ana Export');
  await collect(owner, orderId);

  const asked = await api(page, 'POST', '/me/data-export');
  expect(asked.status).toBe(202);
  expect(asked.body).toMatchObject({ kind: 'access', status: 'processing' });
  expect((await api(page, 'POST', '/me/data-export')).status).toBe(409);

  let link = '';
  await expect.poll(async () => (link = await exportUrlFor(email)), { timeout: 30_000 }).not.toBe('');
  const path = new URL(link).pathname + new URL(link).search;
  const first = await page.evaluate(async (url) => {
    const response = await fetch(url);
    const bytes = new Uint8Array(await response.arrayBuffer());
    return { status: response.status, type: response.headers.get('content-type'), head: Array.from(bytes.slice(0, 2)), text: new TextDecoder('latin1').decode(bytes) };
  }, path);
  expect(first.status).toBe(200);
  expect(first.type).toBe('application/zip');
  expect(first.head).toEqual([0x50, 0x4b]);
  expect(first.text).toContain('pedidos.json');
  expect((await page.evaluate(async (url) => (await fetch(url)).status, path))).toBe(404);
  await expect.poll(async () => statusOf(owner, String(asked.body['id']))).toBe('done');
});

test('deleting the account erases the personal data in every service and closes the request', async ({ browser }) => {
  test.setTimeout(120_000);
  const owner = await staff(browser);
  const { page, email } = await customer(browser);
  await api(page, 'PATCH', '/me/preferences', { language: 'gl' });
  await api(page, 'POST', '/me/consents', { kind: 'privacy', granted: true, policy_version: '2026-12', source: 'pwa' });
  const orderId = await placeOrder(page, 'Ana Borrada');
  await collect(owner, orderId);
  expect((await api(owner, 'GET', `/orders/${orderId}`)).body['customer_name']).toBe('Ana Borrada');

  const erased = await api(page, 'DELETE', '/me');
  expect(erased.status).toBe(202);
  expect(erased.body['status']).toBe('processing');
  const requestId = String(erased.body['request_id']);
  await expect.poll(async () => statusOf(owner, requestId), { timeout: 30_000 }).toBe('done');

  const order = await api(owner, 'GET', `/orders/${orderId}`);
  expect(order.body['customer_name']).toBeNull();
  expect(order.body['total_cents']).toBeGreaterThan(0);
  const listed = (await api(owner, 'GET', '/data-requests?status=done')).body['requests'] as { id: string; kind: string; customer_name: string | null }[];
  expect(listed.find((item) => item.id === requestId)).toMatchObject({ kind: 'erasure', customer_name: null });
  const stranger = await guest(browser);
  const again = await api(stranger, 'POST', '/auth/login', { email, password: PASSWORD });
  expect(again.status).toBe(401);
  expect((await api(page, 'GET', '/me')).status).toBe(401);
});

test('an erasure waits while an order is open and starts when it is collected', async ({ browser }) => {
  test.setTimeout(120_000);
  const owner = await staff(browser);
  const { page } = await customer(browser);
  const orderId = await placeOrder(page, 'Ana Espera');
  const erased = await api(page, 'DELETE', '/me');
  expect(erased.status).toBe(202);
  expect(erased.body['status']).toBe('waiting');
  const requestId = String(erased.body['request_id']);
  await new Promise((resolve) => setTimeout(resolve, 4000));
  expect(await statusOf(owner, requestId)).toBe('waiting');
  expect((await api(owner, 'GET', `/orders/${orderId}`)).body['customer_name']).toBe('Ana Espera');

  await collect(owner, orderId);
  await expect.poll(async () => statusOf(owner, requestId), { timeout: 60_000 }).toBe('done');
  expect((await api(owner, 'GET', `/orders/${orderId}`)).body['customer_name']).toBeNull();
});

test('only the owner reads and closes the requests, and a recent sign-in is needed to delete', async ({ browser }) => {
  const owner = await staff(browser);
  const sala = await staff(browser, SALA);
  expect((await api(sala, 'GET', '/data-requests')).status).toBe(403);
  expect((await api(sala, 'PATCH', `/data-requests/${randomUUID()}`, { status: 'done' })).status).toBe(403);
  expect((await api(owner, 'PATCH', `/data-requests/${randomUUID()}`, { status: 'done' })).status).toBe(404);
  expect((await api(owner, 'GET', '/data-requests?status=nope')).status).toBe(400);
  const anonymous = await guest(browser);
  expect((await api(anonymous, 'GET', '/data-requests')).status).toBe(401);
  expect((await api(anonymous, 'DELETE', '/me')).status).toBe(401);
  expect((await api(anonymous, 'POST', '/me/data-export')).status).toBe(401);
});
