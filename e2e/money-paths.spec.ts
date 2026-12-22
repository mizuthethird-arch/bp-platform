import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { lastFreePickup } from './helpers/pickup.ts';
import { publishEvent } from './helpers/rabbit.ts';
import { ensureOpenShift } from './helpers/shift.ts';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';
const OWNER = 'encargado@example.com';
const SALA = 'sala@example.com';
const VENUE_ID = '11111111-1111-1111-1111-111111111111';

interface Answer {
  status: number;
  body: Record<string, any>;
}

/** Calls the API from the page with its cookies, the CSRF token and a fresh Idempotency-Key. */
function api(page: Page, method: string, path: string, body?: object): Promise<Answer> {
  return page.evaluate(
    async ([verb, url, json, idempotency]) => {
      const csrf = () => document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      if (csrf() === '') await fetch('/api/v1/staff/auth/csrf');
      const response = await fetch(`/api/v1${url}`, {
        method: verb,
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf(), 'Idempotency-Key': idempotency },
        body: json || null,
      });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    [method, path, body ? JSON.stringify(body) : '', randomUUID()] as const,
  );
}

async function staff(browser: Browser, email: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/api/v1/menu');
  const login = await api(page, 'POST', '/staff/auth/login', { email, password: PASSWORD, remember_device: false });
  expect(login.status).toBe(200);
  if (email === OWNER) await ensureOpenShift(page);
  return page;
}

async function openTicket(sala: Page): Promise<{ id: string; total: number }> {
  const opened = await api(sala, 'POST', '/staff/orders', { channel: 'bar' });
  expect(opened.status).toBe(201);
  const id = String(opened.body['id']);
  const menu = (await api(sala, 'GET', '/menu')).body['categories'] as {
    items: { is_available: boolean; variants: { id: string }[] }[];
  }[];
  const variant = menu.flatMap((category) => category.items).find((item) => item.is_available)?.variants[0]?.id;
  const added = await api(sala, 'POST', `/orders/${id}/items`, { items: [{ variant_id: String(variant), qty: 1 }] });
  expect(added.status).toBe(201);
  return { id, total: Number(added.body['total_cents']) };
}

/** Places a guest app order of one available dish and returns its id and total. */
async function placeOrder(browser: Browser, owner: Page): Promise<{ id: string; total: number }> {
  const guest = await (await browser.newContext()).newPage();
  await guest.goto('/api/v1/menu');
  const menu = (await api(guest, 'GET', '/menu')).body['categories'] as {
    items: { is_available: boolean; variants: { id: string }[] }[];
  }[];
  const variant = menu.flatMap((category) => category.items).find((item) => item.is_available)?.variants[0]?.id;
  const pickup = await lastFreePickup((path) => api(guest, 'GET', path));
  expect((await api(owner, 'DELETE', '/venue/pause')).status).toBe(200);
  const placed = await api(guest, 'POST', '/orders', {
    items: [{ variant_id: String(variant), qty: 1 }],
    pickup: String(pickup),
    customer_name: `Cancelado ${randomUUID().slice(0, 6)}`,
  });
  expect(placed.status).toBe(201);
  return { id: String(placed.body['id']), total: Number(placed.body['total_cents']) };
}

test('a cancelled order cannot be charged, split or comped', async ({ browser }) => {
  const sala = await staff(browser, SALA);
  const owner = await staff(browser, OWNER);
  const { id, total } = await placeOrder(browser, owner);
  expect((await api(owner, 'POST', `/orders/${id}/cancel`, { reason: 'e2e T139' })).status).toBe(200);

  const pay = await api(sala, 'POST', `/orders/${id}/payments`, { method: 'cash', amount_cents: total });
  expect(pay.status).toBe(409);
  expect(pay.body['error']['code']).toBe('order_cancelled');
  expect((await api(sala, 'POST', `/orders/${id}/split`, { mode: 'equal', people: 2 })).status).toBe(409);
  expect((await api(owner, 'POST', `/orders/${id}/comps`, { kind: 'percent', percent: 10, reason: 'staff' })).status).toBe(409);
  expect((await api(sala, 'GET', `/orders/${id}/bill`)).status).toBe(200);
});

test('a payment event that payments did not publish does not mark an order paid', async ({ browser }) => {
  const sala = await staff(browser, SALA);
  const { id, total } = await openTicket(sala);

  await publishEvent({
    id: randomUUID(),
    type: 'payment.succeeded',
    occurred_at: new Date().toISOString(),
    producer: 'ordering',
    venue_id: VENUE_ID,
    data: { payment_id: randomUUID(), order_id: id, method: 'cash', amount_cents: total },
  });
  await new Promise((resolve) => setTimeout(resolve, 4000));
  expect((await api(sala, 'GET', `/orders/${id}`)).body['status']).toBe('open');

  expect((await api(sala, 'POST', `/orders/${id}/payments`, { method: 'cash', amount_cents: total })).status).toBe(201);
  await expect.poll(async () => (await api(sala, 'GET', `/orders/${id}`)).body['status'], { timeout: 20_000 }).toBe('paid');
});
