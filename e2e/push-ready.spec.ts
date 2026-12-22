import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { lastFreePickup } from './helpers/pickup.ts';
import { capturedPushes, clearPushes, createSinkSubscription } from './helpers/push-sink.ts';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';

interface Answer {
  status: number;
  body: Record<string, any>;
}

function api(page: Page, method: string, path: string, body?: object, extra: Record<string, string> = {}): Promise<Answer> {
  return page.evaluate(
    async ([verb, url, json, more]) => {
      const csrf = () => document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      if (csrf() === '') await fetch('/api/v1/staff/auth/csrf');
      const response = await fetch(`/api/v1${url}`, {
        method: verb,
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf(), ...JSON.parse(more) },
        body: json || null,
      });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    [method, path, body ? JSON.stringify(body) : '', JSON.stringify(extra)] as const,
  );
}

async function owner(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/login');
  expect((await api(page, 'POST', '/staff/auth/login', { email: 'encargado@example.com', password: PASSWORD })).status).toBe(200);
  return page;
}

async function placeGuestOrder(page: Page): Promise<{ id: string; token: string }> {
  const menu = await api(page, 'GET', '/menu');
  const items = (menu.body['categories'] as { items: { is_available: boolean; variants: { id: string }[] }[] }[]).flatMap((category) => category.items);
  const variant = items.find((item) => item.is_available)?.variants[0]?.id;
  const pickup = await lastFreePickup((path) => api(page, 'GET', path));
  const placed = await api(page, 'POST', '/orders', { items: [{ variant_id: variant, qty: 1 }], pickup, customer_name: 'T212' }, { 'Idempotency-Key': randomUUID() });
  expect(placed.status).toBe(201);
  return { id: String(placed.body['id']), token: String(placed.body['tracking_token']) };
}

const subscribe = (page: Page, body: object) => api(page, 'POST', '/push/subscriptions', body);

/** Notify learns about an order from an event, so a subscribe right after checkout may answer 404 for a moment. */
async function subscribeWhenKnown(page: Page, body: object): Promise<Answer> {
  let answer = await subscribe(page, body);
  for (let attempt = 0; attempt < 20 && answer.status === 404; attempt += 1) {
    await page.waitForTimeout(500);
    answer = await subscribe(page, body);
  }
  return answer;
}

test('a guest subscribes to the ready push, gets it once the order is ready, and a wrong token is refused', async ({ browser }) => {
  await clearPushes();
  const staff = await owner(browser);
  const guest = await (await browser.newContext()).newPage();
  await guest.goto('/api/v1/menu');
  const { id, token } = await placeGuestOrder(guest);
  const device = await createSinkSubscription();
  const subscription = { endpoint: device.endpoint, keys: device.keys };

  const key = await api(guest, 'GET', '/push/vapid-key');
  expect(key.body['public_key']).toMatch(/^[A-Za-z0-9_-]{80,}$/);
  expect((await subscribeWhenKnown(guest, { kind: 'guest', order_id: id, tracking_token: token, subscription })).status).toBe(201);
  expect((await subscribe(guest, { kind: 'guest', order_id: id, tracking_token: 'f'.repeat(32), subscription })).status).toBe(404);
  const outside = { ...subscription, endpoint: 'http://169.254.169.254/x' };
  expect((await subscribe(guest, { kind: 'guest', order_id: id, tracking_token: token, subscription: outside })).status).toBe(400);
  expect((await subscribe(guest, { kind: 'customer', subscription })).status).toBe(401);

  expect((await api(staff, 'POST', `/orders/${id}/status`, { to: 'preparing' })).status).toBe(200);
  expect(await capturedPushes(device.id)).toHaveLength(0);
  expect((await api(staff, 'POST', `/orders/${id}/status`, { to: 'ready' })).status).toBe(200);
  await expect.poll(async () => (await capturedPushes(device.id)).length, { timeout: 10000 }).toBe(1);
  const [push] = await capturedPushes(device.id);
  expect(JSON.parse(push?.payload ?? '{}').body).toMatch(/^Tu pedido #\d+ está listo$/);
});

test('an unsubscribed guest gets no push', async ({ browser }) => {
  await clearPushes();
  const staff = await owner(browser);
  const guest = await (await browser.newContext()).newPage();
  await guest.goto('/api/v1/menu');
  const { id, token } = await placeGuestOrder(guest);
  const device = await createSinkSubscription();
  const created = await subscribeWhenKnown(guest, { kind: 'guest', order_id: id, tracking_token: token, subscription: { endpoint: device.endpoint, keys: device.keys } });
  expect(created.status).toBe(201);
  expect((await api(guest, 'DELETE', `/push/subscriptions/${String(created.body['id'])}`)).status).toBe(204);
  expect((await api(staff, 'POST', `/orders/${id}/status`, { to: 'preparing' })).status).toBe(200);
  expect((await api(staff, 'POST', `/orders/${id}/status`, { to: 'ready' })).status).toBe(200);
  await guest.waitForTimeout(3000);
  expect(await capturedPushes(device.id)).toHaveLength(0);
});
