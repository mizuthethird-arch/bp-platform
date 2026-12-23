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

const sum = (parts: { amount_cents: number }[]) => parts.reduce((total, part) => total + part.amount_cents, 0);

test.beforeEach(async ({ browser }) => {
  const owner = await staff(browser, OWNER);
  expect((await api(owner, 'DELETE', '/venue/pause')).status).toBe(200);
  await owner.context().close();
});

test('an equal split adds up to the total, each part is paid once and nothing can be overpaid', async ({ browser }) => {
  const customer = await guest(browser);
  const id = await placeOrder(customer, `Reparto ${randomUUID().slice(0, 6)}`, 3);
  const sala = await staff(browser, SALA);

  const bill = (await api(sala, 'GET', `/orders/${id}/bill`)).body;
  expect(bill['due_cents']).toBe(bill['total_cents']);
  expect(bill['items']).toHaveLength(1);

  const made = await api(sala, 'POST', `/orders/${id}/split`, { mode: 'equal', people: 3 });
  expect(made.status).toBe(201);
  const parts = made.body['parts'] as { id: string; amount_cents: number }[];
  expect(parts).toHaveLength(3);
  expect(sum(parts)).toBe(bill['total_cents']);
  expect(parts[0]!.amount_cents).toBeGreaterThanOrEqual(parts[1]!.amount_cents);

  expect((await api(sala, 'POST', `/orders/${id}/payments`, { method: 'cash', amount_cents: 1 })).body['error']['code']).toBe('split_open');
  const wrong = await api(sala, 'POST', `/orders/${id}/payments`, {
    method: 'cash',
    amount_cents: parts[0]!.amount_cents + 1,
    split_part_id: parts[0]!.id,
  });
  expect(wrong.status).toBe(422);

  const first = await api(sala, 'POST', `/orders/${id}/payments`, {
    method: 'cash',
    amount_cents: parts[0]!.amount_cents,
    tendered_cents: parts[0]!.amount_cents + 500,
    split_part_id: parts[0]!.id,
  });
  expect(first.status).toBe(201);
  expect(first.body['change_cents']).toBe(500);
  expect((await api(sala, 'POST', `/orders/${id}/payments`, { method: 'cash', amount_cents: parts[0]!.amount_cents, split_part_id: parts[0]!.id })).body['error']['code']).toBe('part_paid');
  expect((await api(sala, 'POST', `/orders/${id}/split`, { mode: 'equal', people: 2 })).body['error']['code']).toBe('split_in_progress');
  expect((await api(sala, 'DELETE', `/orders/${id}/split`)).status).toBe(409);

  for (const part of parts.slice(1)) {
    const paid = await api(sala, 'POST', `/orders/${id}/payments`, {
      method: 'card_terminal',
      amount_cents: part.amount_cents,
      split_part_id: part.id,
    });
    expect(paid.status).toBe(201);
  }

  const done = (await api(sala, 'GET', `/orders/${id}/bill`)).body;
  expect(done['paid_cents']).toBe(bill['total_cents']);
  expect(done['due_cents']).toBe(0);
  expect(done['split']).toBeNull();
  const over = await api(sala, 'POST', `/orders/${id}/payments`, { method: 'cash', amount_cents: 1 });
  expect(over.status).toBe(422);
});

test('a split by amount and a split by dishes add up, and a new split replaces the open one', async ({ browser }) => {
  const customer = await guest(browser);
  const id = await placeOrder(customer, `Importe ${randomUUID().slice(0, 6)}`, 2);
  const sala = await staff(browser, SALA);
  const total = (await api(sala, 'GET', `/orders/${id}/bill`)).body['total_cents'] as number;
  const line = (await api(sala, 'GET', `/orders/${id}/bill`)).body['items'][0].id as string;

  const wrong = await api(sala, 'POST', `/orders/${id}/split`, { mode: 'amount', amounts_cents: [1, total] });
  expect(wrong.status).toBe(422);
  const byAmount = await api(sala, 'POST', `/orders/${id}/split`, { mode: 'amount', amounts_cents: [1, total - 1] });
  expect(byAmount.status).toBe(201);
  expect(sum(byAmount.body['parts'])).toBe(total);

  const byItems = await api(sala, 'POST', `/orders/${id}/split`, {
    mode: 'items',
    groups: [
      { label: 'Cuenta A', lines: [{ line_id: line, qty: 1 }] },
      { label: 'Cuenta B', lines: [{ line_id: line, qty: 1 }] },
    ],
  });
  expect(byItems.status).toBe(201);
  expect(sum(byItems.body['parts'])).toBe(total);
  expect(byItems.body['parts'][0].label).toBe('Cuenta A');
  const open = (await api(sala, 'GET', `/orders/${id}/bill`)).body['split'];
  expect(open.id).toBe(byItems.body['id']);

  const missing = await api(sala, 'POST', `/orders/${id}/split`, {
    mode: 'items',
    groups: [{ lines: [{ line_id: line, qty: 1 }] }, { lines: [{ line_id: line, qty: 2 }] }],
  });
  expect(missing.status).toBe(422);
  expect((await api(sala, 'DELETE', `/orders/${id}/split`)).status).toBe(204);
  expect((await api(sala, 'DELETE', `/orders/${id}/split`)).status).toBe(404);
});

test('only the owner comps, a comp lowers what is left and never lets paid plus comped pass the total', async ({ browser }) => {
  const customer = await guest(browser);
  const id = await placeOrder(customer, `Invita ${randomUUID().slice(0, 6)}`, 2);
  const sala = await staff(browser, SALA);
  const owner = await staff(browser, OWNER);
  const bill = (await api(owner, 'GET', `/orders/${id}/bill`)).body;
  const total = bill['total_cents'] as number;
  const line = bill['items'][0].id as string;

  expect((await api(sala, 'POST', `/orders/${id}/comps`, { kind: 'percent', percent: 10, reason: 'staff' })).status).toBe(403);
  expect((await api(owner, 'POST', `/orders/${id}/comps`, { kind: 'amount', amount_cents: total + 1, reason: 'staff' })).status).toBe(422);

  const lines = await api(owner, 'POST', `/orders/${id}/comps`, { kind: 'lines', lines: [{ line_id: line, qty: 1 }], reason: 'regular_customer' });
  expect(lines.status).toBe(201);
  const afterLine = (await api(owner, 'GET', `/orders/${id}/bill`)).body;
  expect(afterLine['comped_cents']).toBe(lines.body['amount_cents']);
  expect(afterLine['due_cents']).toBe(total - lines.body['amount_cents']);
  expect((await api(owner, 'POST', `/orders/${id}/comps`, { kind: 'lines', lines: [{ line_id: line, qty: 2 }], reason: 'staff' })).status).toBe(422);

  await api(sala, 'POST', `/orders/${id}/split`, { mode: 'equal', people: 2 });
  expect((await api(owner, 'POST', `/orders/${id}/comps`, { kind: 'percent', percent: 10, reason: 'staff' })).body['error']['code']).toBe('split_open');
  expect((await api(sala, 'DELETE', `/orders/${id}/split`)).status).toBe(204);

  const rest = total - (lines.body['amount_cents'] as number);
  expect((await api(sala, 'POST', `/orders/${id}/payments`, { method: 'cash', amount_cents: rest + 1 })).status).toBe(422);
  const all = await api(owner, 'POST', `/orders/${id}/comps`, { kind: 'percent', percent: 100, reason: 'bar_error' });
  expect(all.status).toBe(201);
  const settled = (await api(owner, 'GET', `/orders/${id}/bill`)).body;
  expect(settled['due_cents']).toBe(0);
  expect((await api(sala, 'POST', `/orders/${id}/payments`, { method: 'cash', amount_cents: 1 })).status).toBe(422);
});

test('the console charges an order in parts: split, charge each part, bill settled', async ({ browser }) => {
  const customer = await guest(browser);
  const name = `Cobro ${randomUUID().slice(0, 6)}`;
  await placeOrder(customer, name, 3);
  const owner = await staff(browser, OWNER);
  await owner.goto('/console');
  const card = owner.getByRole('article').filter({ hasText: name });
  await expect(card).toBeVisible({ timeout: 5000 });

  await card.getByRole('button', { name: /^Cobrar/ }).click();
  const dialog = owner.getByRole('dialog');
  await expect(dialog.getByText('Por cobrar')).toBeVisible();
  await dialog.getByRole('button', { name: 'Dividir la cuenta' }).click();
  await dialog.getByRole('button', { name: 'Más personas' }).click();
  await dialog.getByRole('button', { name: 'Dividir' }).click();

  const parts = dialog.getByRole('region', { name: 'División de la cuenta' });
  await expect(parts.getByText(/^Parte 1/)).toBeVisible();
  await expect(parts.getByText(/^Parte 3/)).toBeVisible();
  await owner.screenshot({ path: 'e2e/artifacts/split-parts.png' });

  for (let part = 1; part <= 3; part += 1) {
    await parts.getByRole('button', { name: `Cobrar parte ${String(part)}` }).click();
    if (part === 2) await dialog.getByRole('tab', { name: 'Tarjeta' }).click();
    await dialog.getByRole('button', { name: /^Cobrar \d/ }).click();
    if (part < 3) await expect(parts.getByText('Pagada')).toHaveCount(part);
  }
  await expect(dialog.getByText('Cuenta cobrada.')).toBeVisible();
  await owner.screenshot({ path: 'e2e/artifacts/split-settled.png' });
  await dialog.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await expect(dialog).toHaveCount(0);
});

test('the owner gives an invitación on the console, and the floor has to ask for it', async ({ browser }) => {
  const customer = await guest(browser);
  const name = `Cortesia ${randomUUID().slice(0, 6)}`;
  await placeOrder(customer, name, 2);

  const sala = await staff(browser, SALA);
  await sala.goto('/console');
  const salaCard = sala.getByRole('article').filter({ hasText: name });
  await salaCard.getByRole('button', { name: /^Cobrar/ }).click();
  await expect(sala.getByRole('button', { name: 'Dividir la cuenta' })).toBeVisible();
  await sala.getByRole('button', { name: 'Invitación o descuento' }).click();
  await expect(sala.getByRole('button', { name: 'Pedir aprobación' })).toBeVisible();
  await expect(sala.getByRole('button', { name: 'Aplicar invitación' })).toHaveCount(0);
  await sala.getByRole('button', { name: 'Volver' }).click();
  await sala.getByRole('button', { name: 'Cerrar', exact: true }).click();

  const owner = await staff(browser, OWNER);
  await owner.goto('/console');
  await owner.getByRole('article').filter({ hasText: name }).getByRole('button', { name: /^Cobrar/ }).click();
  await owner.getByRole('button', { name: 'Invitación o descuento' }).click();
  await owner.getByRole('tab', { name: '% del total' }).click();
  await owner.getByLabel('Porcentaje (1 a 100)').fill('50');
  await owner.getByLabel(/^Motivo/).selectOption('long_wait');
  await owner.getByRole('button', { name: 'Aplicar invitación' }).click();
  await expect(owner.getByText('Invitado')).toBeVisible();
  await owner.screenshot({ path: 'e2e/artifacts/comp-applied.png' });
});
