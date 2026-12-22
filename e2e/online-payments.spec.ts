import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { expireOnlinePayment, orderState } from './helpers/ordering-db.ts';
import { ensureOpenShift } from './helpers/shift.ts';
import { keepBarOpen } from './helpers/open-all-day.ts';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

keepBarOpen();

const PASSWORD = 'Str0ng!Pass#1';
const OWNER = 'encargado@example.com';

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

async function guest(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/api/v1/menu');
  return page;
}

async function owner(browser: Browser): Promise<Page> {
  const page = await guest(browser);
  const login = await api(page, 'POST', '/staff/auth/login', { email: OWNER, password: PASSWORD, remember_device: false });
  expect(login.status).toBe(200);
  await ensureOpenShift(page);
  return page;
}

/** Places a guest order to pay online and waits until payments has its provider page. */
async function onlineOrder(page: Page): Promise<{ id: string; total: number; url: string }> {
  const menu = await api(page, 'GET', '/menu');
  const categories = menu.body['categories'] as { items: { is_available: boolean; variants: { id: string }[] }[] }[];
  const variant = categories.flatMap((category) => category.items).find((item) => item.is_available && item.variants.length > 0)?.variants[0]?.id;
  const placed = await api(page, 'POST', '/orders', {
    items: [{ variant_id: String(variant), qty: 1 }],
    pickup: 'asap',
    customer_name: 'Pago online',
    payment_mode: 'online',
  });
  expect(placed.status).toBe(201);
  const id = String(placed.body['id']);
  let session: Answer = { status: 0, body: {} };
  await expect
    .poll(async () => (session = await api(page, 'POST', `/orders/${id}/payment-intent`)).status, { timeout: 15_000 })
    .toBe(200);
  expect(session.body).toMatchObject({ order_id: id, status: 'open', currency: 'EUR' });
  expect(String(session.body['redirect_url'])).toMatch(/^https:\/\/pay\.bp\.localhost\/s\/cs_/);
  return { id, total: Number(session.body['amount_cents']), url: String(session.body['redirect_url']) };
}

const sessionStatus = async (page: Page, id: string) =>
  String((await api(page, 'POST', `/orders/${id}/payment-intent`)).body['status']);

test.beforeEach(async ({ browser }) => {
  const page = await owner(browser);
  expect((await api(page, 'DELETE', '/venue/pause')).status).toBe(200);
  await page.context().close();
});

test('an online order paid with Bizum on the provider page is confirmed and recorded as bizum', async ({ browser }) => {
  const customer = await guest(browser);
  const order = await onlineOrder(customer);
  expect(await orderState(order.id)).toEqual({ status: 'new', cancel_reason: null });

  const pay = await customer.context().newPage();
  await pay.goto(order.url);
  await pay.getByLabel('Bizum').check();
  await pay.getByRole('button', { name: 'Pagar' }).click();
  await expect(pay.getByRole('heading', { name: 'Estado: paid' })).toBeVisible();

  await expect.poll(() => sessionStatus(customer, order.id), { timeout: 15_000 }).toBe('succeeded');
  const staff = await owner(browser);
  await expect
    .poll(async () => (await api(staff, 'GET', `/orders/${order.id}/payments`)).body['items']?.[0]?.method, {
      timeout: 15_000,
    })
    .toBe('bizum');
  expect(await orderState(order.id)).toEqual({ status: 'new', cancel_reason: null });
});

test('Rechazar on the provider page cancels the order with payment_failed', async ({ browser }) => {
  const customer = await guest(browser);
  const order = await onlineOrder(customer);
  const pay = await customer.context().newPage();
  await pay.goto(order.url);
  await pay.getByRole('button', { name: 'Rechazar' }).click();
  await expect(pay.getByRole('heading', { name: 'Estado: failed' })).toBeVisible();
  await expect.poll(() => orderState(order.id), { timeout: 15_000 }).toEqual({
    status: 'cancelled',
    cancel_reason: 'payment_failed',
  });
});

test('3-D Secure asks to authenticate first, then pays the order by card', async ({ browser }) => {
  const customer = await guest(browser);
  const order = await onlineOrder(customer);
  const pay = await customer.context().newPage();
  await pay.goto(order.url);
  await pay.getByRole('button', { name: '3-D Secure' }).click();
  await expect(pay.getByRole('heading', { name: 'Verificación 3-D Secure' })).toBeVisible();
  expect(await sessionStatus(customer, order.id)).toBe('open');
  await pay.getByRole('button', { name: 'Autenticar' }).click();
  await expect.poll(() => sessionStatus(customer, order.id), { timeout: 15_000 }).toBe('succeeded');
  const staff = await owner(browser);
  await expect
    .poll(async () => (await api(staff, 'GET', `/orders/${order.id}/payments`)).body['items']?.[0]?.method, {
      timeout: 15_000,
    })
    .toBe('card_online');
});

test('no payment in time cancels with payment_timeout, and a late payment is refunded in full', async ({ browser }) => {
  const customer = await guest(browser);
  const order = await onlineOrder(customer);
  await expireOnlinePayment(order.id);
  await expect.poll(() => orderState(order.id), { timeout: 15_000 }).toEqual({
    status: 'cancelled',
    cancel_reason: 'payment_timeout',
  });

  const pay = await customer.context().newPage();
  await pay.goto(order.url);
  await pay.getByRole('button', { name: 'Pagar' }).click();
  const staff = await owner(browser);
  await expect
    .poll(async () => (await api(staff, 'GET', `/orders/${order.id}/payments`)).body['refunded_cents'], {
      timeout: 20_000,
    })
    .toBe(order.total);
});

test('the owner refunds part of an online payment through the provider', async ({ browser }) => {
  const customer = await guest(browser);
  const order = await onlineOrder(customer);
  const pay = await customer.context().newPage();
  await pay.goto(order.url);
  await pay.getByRole('button', { name: 'Pagar' }).click();
  const staff = await owner(browser);
  let payments: Answer = { status: 0, body: {} };
  await expect
    .poll(async () => (payments = await api(staff, 'GET', `/orders/${order.id}/payments`)).body['items']?.length, {
      timeout: 15_000,
    })
    .toBe(1);
  const paymentId = String(payments.body['items'][0]['id']);
  const refund = await api(staff, 'POST', `/payments/${paymentId}/refunds`, { amount_cents: 100, reason: 'Falta un plato' });
  expect(refund.status).toBe(201);
  expect(refund.body).toMatchObject({ method: 'card_online', amount_cents: 100 });
  const over = await api(staff, 'POST', `/payments/${paymentId}/refunds`, { amount_cents: order.total, reason: 'Demasiado' });
  expect(over.status).toBe(422);
});

test('a forged webhook is refused through the gateway and changes nothing', async ({ browser }) => {
  const customer = await guest(browser);
  const order = await onlineOrder(customer);
  const body = JSON.stringify({
    id: `evt_${randomUUID()}`,
    type: 'payment.succeeded',
    created: Math.floor(Date.now() / 1000),
    data: { session_id: order.url.split('/s/')[1], amount_cents: order.total, currency: 'EUR', method: 'card' },
  });
  const forged = await customer.evaluate(
    async ([json, signature]) =>
      (await fetch('/api/v1/webhooks/payments/sim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Sim-Signature': signature },
        body: json,
      })).status,
    [body, `t=${Math.floor(Date.now() / 1000)},v1=${'0'.repeat(64)}`] as const,
  );
  expect(forged).toBe(400);
  expect(await sessionStatus(customer, order.id)).toBe('open');
});
