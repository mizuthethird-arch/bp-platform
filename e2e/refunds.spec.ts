import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { lastFreePickup } from './helpers/pickup.ts';
import { ensureOpenShift } from './helpers/shift.ts';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';
const OWNER = 'encargado@example.com';
const SALA = 'sala@example.com';

interface Answer {
  status: number;
  body: Record<string, any>;
}

/** Calls the API from the page with its cookies, the CSRF token and a fresh Idempotency-Key. */
function api(page: Page, method: string, path: string, body?: object, key = randomUUID()): Promise<Answer> {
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
    [method, path, body ? JSON.stringify(body) : '', key] as const,
  );
}

async function guest(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/api/v1/menu');
  return page;
}

async function staff(browser: Browser, email: string): Promise<Page> {
  const page = await guest(browser);
  const login = await api(page, 'POST', '/staff/auth/login', { email, password: PASSWORD, remember_device: false });
  expect(login.status).toBe(200);
  if (email === OWNER) await ensureOpenShift(page);
  return page;
}

/** Places a guest app order of qty units of one available dish. */
async function placeOrder(page: Page, name: string, qty: number): Promise<string> {
  const menu = await api(page, 'GET', '/menu');
  const categories = menu.body['categories'] as { items: { is_available: boolean; variants: { id: string }[] }[] }[];
  const variant = categories.flatMap((category) => category.items).find((item) => item.is_available)?.variants[0]?.id;
  const pickup = await lastFreePickup((path) => api(page, 'GET', path));
  const placed = await api(page, 'POST', '/orders', {
    items: [{ variant_id: String(variant), qty }],
    pickup: String(pickup),
    customer_name: name,
  });
  expect(placed.status).toBe(201);
  return String(placed.body['id']);
}

/** Charges the whole bill of an order in cash and returns the payment. */
async function payAll(sala: Page, orderId: string, method: 'cash' | 'card_terminal' = 'cash'): Promise<Answer> {
  const bill = (await api(sala, 'GET', `/orders/${orderId}/bill`)).body;
  const paid = await api(sala, 'POST', `/orders/${orderId}/payments`, { method, amount_cents: bill['due_cents'] });
  expect(paid.status).toBe(201);
  return paid;
}

test.beforeEach(async ({ browser }) => {
  const owner = await staff(browser, OWNER);
  expect((await api(owner, 'DELETE', '/venue/pause')).status).toBe(200);
  await owner.context().close();
});

test('the owner refunds a payment in parts, never above what was paid, and the floor cannot refund', async ({ browser }) => {
  const customer = await guest(browser);
  const id = await placeOrder(customer, `Reembolso ${randomUUID().slice(0, 6)}`, 2);
  const sala = await staff(browser, SALA);
  const owner = await staff(browser, OWNER);
  const payment = await payAll(sala, id);
  const paid = payment.body['amount_cents'] as number;
  const path = `/payments/${String(payment.body['id'])}/refunds`;

  expect((await api(sala, 'POST', path, { amount_cents: 100, reason: 'Plato frío' })).status).toBe(403);
  expect((await api(owner, 'POST', path, { amount_cents: paid + 1, reason: 'Demasiado' })).status).toBe(422);
  expect((await api(owner, 'POST', path, { amount_cents: 0, reason: 'Cero' })).status).toBe(400);
  expect((await api(owner, 'POST', path, { amount_cents: 100, reason: 'x' })).status).toBe(400);
  expect((await api(owner, 'POST', `/payments/${randomUUID()}/refunds`, { amount_cents: 100, reason: 'No existe' })).status).toBe(404);

  const key = randomUUID();
  const first = await api(owner, 'POST', path, { amount_cents: 100, reason: 'Plato frío' }, key);
  expect(first.status).toBe(201);
  expect(first.body).toMatchObject({ payment_id: payment.body['id'], order_id: id, method: 'cash', amount_cents: 100, reason: 'Plato frío' });
  const again = await api(owner, 'POST', path, { amount_cents: 100, reason: 'Plato frío' }, key);
  expect(again.body['id']).toBe(first.body['id']);
  expect((await api(owner, 'POST', path, { amount_cents: 50, reason: 'Plato frío' }, key)).body['error']['code']).toBe('idempotency_key_reused');

  const rest = paid - 100;
  expect((await api(owner, 'POST', path, { amount_cents: rest + 1, reason: 'Un poco más' })).status).toBe(422);
  expect((await api(owner, 'POST', path, { amount_cents: rest, reason: 'Resto' })).status).toBe(201);
  expect((await api(owner, 'POST', path, { amount_cents: 1, reason: 'Un céntimo' })).status).toBe(422);

  const list = (await api(sala, 'GET', `/orders/${id}/payments`)).body;
  expect(list['paid_cents']).toBe(paid);
  expect(list['refunded_cents']).toBe(paid);
  expect(list['items'][0]['refunded_cents']).toBe(paid);
  const bill = (await api(sala, 'GET', `/orders/${id}/bill`)).body;
  expect(bill['due_cents']).toBe(0);
});

test('parallel refunds of one payment never add up to more than it was paid', async ({ browser }) => {
  const customer = await guest(browser);
  const id = await placeOrder(customer, `Paralelo ${randomUUID().slice(0, 6)}`, 3);
  const sala = await staff(browser, SALA);
  const owner = await staff(browser, OWNER);
  const payment = await payAll(sala, id, 'card_terminal');
  const paid = payment.body['amount_cents'] as number;
  const each = Math.ceil(paid / 2) + 1;

  const answers = await Promise.all(
    Array.from({ length: 6 }, (_, index) =>
      api(owner, 'POST', `/payments/${String(payment.body['id'])}/refunds`, { amount_cents: each, reason: `Petición ${String(index)}` }),
    ),
  );
  expect(answers.filter((answer) => answer.status === 201)).toHaveLength(1);
  expect(answers.filter((answer) => answer.status === 422)).toHaveLength(5);
  const list = (await api(sala, 'GET', `/orders/${id}/payments`)).body;
  expect(list['refunded_cents']).toBe(each);
  expect(list['refunded_cents']).toBeLessThanOrEqual(paid);
});

test('a refund needs a session and the CSRF token', async ({ browser }) => {
  const customer = await guest(browser);
  const id = await placeOrder(customer, `Sesion ${randomUUID().slice(0, 6)}`, 1);
  const sala = await staff(browser, SALA);
  const payment = await payAll(sala, id);
  const path = `/payments/${String(payment.body['id'])}/refunds`;

  expect((await api(customer, 'POST', path, { amount_cents: 100, reason: 'Sin sesión' })).status).toBe(401);
  const owner = await staff(browser, OWNER);
  const noCsrf = await owner.evaluate(
    async ([url]) => {
      const response = await fetch(`/api/v1${url}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify({ amount_cents: 100, reason: 'Sin CSRF' }),
      });
      return response.status;
    },
    [path] as const,
  );
  expect(noCsrf).toBe(403);
});

test('the console lets only the owner refund a payment from the bill', async ({ browser }) => {
  const customer = await guest(browser);
  const name = `Devolucion ${randomUUID().slice(0, 6)}`;
  const id = await placeOrder(customer, name, 2);
  const sala = await staff(browser, SALA);
  await payAll(sala, id);

  await sala.goto('/console');
  await sala.getByRole('article').filter({ hasText: name }).getByRole('button', { name: /^Cobrar/ }).click();
  await expect(sala.getByText('Cuenta cobrada.')).toBeVisible();
  await expect(sala.getByRole('region', { name: 'Cobros de la cuenta' })).toHaveCount(0);

  const owner = await staff(browser, OWNER);
  await owner.goto('/console');
  await owner.getByRole('article').filter({ hasText: name }).getByRole('button', { name: /^Cobrar/ }).click();
  const dialog = owner.getByRole('dialog');
  const payments = dialog.getByRole('region', { name: 'Cobros de la cuenta' });
  await expect(payments.getByText(/^Efectivo · /)).toBeVisible();
  await payments.getByRole('button', { name: /^Reembolsar efectivo/ }).click();

  await dialog.getByLabel('Importe a reembolsar').fill('999999');
  await expect(dialog.getByRole('alert')).toContainText('El importe va de 0,01 €');
  await dialog.getByLabel('Importe a reembolsar').fill('1');
  await dialog.getByLabel('Motivo').fill('Plato frío');
  await owner.screenshot({ path: 'e2e/artifacts/refund-form.png' });
  await dialog.getByRole('button', { name: 'Reembolsar 1,00 €' }).click();

  await expect(dialog.getByText('Reembolsado', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('region', { name: 'Cobros de la cuenta' }).getByText(/reembolsado 1,00 €/)).toBeVisible();
  await owner.screenshot({ path: 'e2e/artifacts/refund-done.png' });
  await dialog.getByRole('button', { name: 'Cerrar' }).click();
  await expect(dialog).toHaveCount(0);
});
