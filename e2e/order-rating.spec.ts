import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { keepBarOpen } from './helpers/open-all-day.ts';
import { watchEvents } from './helpers/rabbit.ts';
import { ensureOpenShift } from './helpers/shift.ts';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

keepBarOpen();

const PASSWORD = 'Str0ng!Pass#1';
const OWNER = 'encargado@example.com';

interface Answer {
  status: number;
  body: Record<string, any>;
}

/** Calls the API from the page with its cookies, the CSRF token, a fresh Idempotency-Key and the tracking token of an order. */
function api(page: Page, method: string, path: string, body?: object, token = ''): Promise<Answer> {
  return page.evaluate(
    async ([verb, url, json, idempotency, tracking]) => {
      const csrf = () => document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      if (csrf() === '') await fetch('/api/v1/staff/auth/csrf');
      const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf(), 'Idempotency-Key': idempotency };
      if (tracking !== '') headers['X-Tracking-Token'] = tracking;
      const response = await fetch(`/api/v1${url}`, { method: verb, cache: 'no-store', headers, body: json || null });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    [method, path, body ? JSON.stringify(body) : '', randomUUID(), token] as const,
  );
}

async function visitor(browser: Browser): Promise<Page> {
  const opened = await (await browser.newContext()).newPage();
  await opened.goto('/api/v1/menu');
  return opened;
}

async function owner(browser: Browser): Promise<Page> {
  const staff = await visitor(browser);
  expect((await api(staff, 'POST', '/staff/auth/login', { email: OWNER, password: PASSWORD, remember_device: false })).status).toBe(200);
  await ensureOpenShift(staff);
  return staff;
}

async function placeOrder(guest: Page): Promise<{ id: string; number: number; token: string }> {
  const menu = await api(guest, 'GET', '/menu');
  const items = (menu.body['categories'] as { items: { is_available: boolean; variants: { id: string }[] }[] }[]).flatMap((category) => category.items);
  const variant = items.find((item) => item.is_available && item.variants.length > 0)?.variants[0]?.id;
  const placed = await api(guest, 'POST', '/orders', { items: [{ variant_id: variant, qty: 1 }], pickup: 'asap', customer_name: 'Valora' });
  expect(placed.status, JSON.stringify(placed.body)).toBe(201);
  return { id: String(placed.body['id']), number: Number(placed.body['number']), token: String(placed.body['tracking_token']) };
}

test('a guest rates a collected order once from the tracking page and the owner is told about the low rating', async ({ browser }) => {
  const staff = await owner(browser);
  const guest = await visitor(browser);
  const alerts = await watchEvents('alert.raised');
  const order = await placeOrder(guest);
  const rate = (token: string) => api(guest, 'POST', `/orders/${order.id}/feedback`, { rating: 5 }, token);
  const moveTo = async (to: string) => expect((await api(staff, 'POST', `/orders/${order.id}/status`, { to })).status).toBe(200);

  await moveTo('preparing');
  await moveTo('ready');
  await expect
    .poll(async () => (await rate(order.token)).body['error']?.['code'], { intervals: [3000], timeout: 10_000 })
    .toBe('not_collected');
  await moveTo('collected');

  await guest.goto(`/pedido?id=${order.id}#${order.token}`);
  await expect(guest.getByRole('heading', { name: '¿Qué tal estaba?' })).toBeVisible();
  await guest.getByRole('radio', { name: '2 de 5' }).click();
  const send = guest.getByRole('button', { name: 'Enviar valoración' });
  await expect(async () => {
    if (await send.isVisible()) await send.click();
    await expect(guest.getByText('¡Gracias por tu valoración!')).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 15_000 });

  const list = await api(staff, 'GET', '/feedback');
  expect(list.status).toBe(200);
  const stored = (list.body['items'] as Record<string, unknown>[]).find((item) => item['order_id'] === order.id);
  expect(stored).toMatchObject({ order_number: order.number, rating: 2, comment: null });

  const again = await rate(order.token);
  expect([again.status, again.body['error']['code']]).toEqual([409, 'already_rated']);
  const wrong = await rate('0'.repeat(32));
  expect([wrong.status, wrong.body['error']['code']]).toEqual([404, 'not_found']);
  expect((await api(guest, 'GET', '/feedback')).status).toBe(401);

  const alertOfOrder = async () => (await alerts()).map((event) => event.data as Record<string, unknown>).find((data) => data['order_id'] === order.id && data['kind'] === 'low_rating');
  await expect.poll(alertOfOrder, { timeout: 15_000 }).toMatchObject({ roles: ['owner'], number: order.number, rating: 2 });
});
