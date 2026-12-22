import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { resetShifts } from './helpers/payments-db.ts';
import { lastFreePickup } from './helpers/pickup.ts';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';
const OWNER = 'encargado@example.com';
const KITCHEN = 'cocina@example.com';
const OWNER_PIN = '4321';

interface Answer {
  status: number;
  body: Record<string, any>;
}

/** Calls the API from the page with its cookies, the CSRF token and a fresh Idempotency-Key. */
function api(
  page: Page,
  method: string,
  path: string,
  body?: object,
  key = randomUUID(),
  extra: Record<string, string> = {},
): Promise<Answer> {
  return page.evaluate(
    async ([verb, url, json, idempotency, more]) => {
      const csrf = () => document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      if (csrf() === '') await fetch('/api/v1/staff/auth/csrf');
      const response = await fetch(`/api/v1${url}`, {
        method: verb,
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf(), 'Idempotency-Key': idempotency, ...more },
        body: json || null,
      });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    [method, path, body ? JSON.stringify(body) : '', key, extra] as const,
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

const current = async (page: Page) => (await api(page, 'GET', '/shifts/current')).body['shift'] as Record<string, any> | null;

test.beforeEach(async ({ browser }) => {
  await resetShifts();
  const owner = await staff(browser, OWNER);
  expect((await api(owner, 'DELETE', '/venue/pause')).status).toBe(200);
  await owner.context().close();
});

test('only staff with shifts.manage reach the shift routes', async ({ browser }) => {
  const anonymous = await guest(browser);
  expect((await api(anonymous, 'GET', '/shifts/current')).status).toBe(401);
  expect((await api(anonymous, 'POST', '/shifts', { float_cents: 100 })).status).toBe(401);
  expect((await api(anonymous, 'POST', `/shifts/${randomUUID()}/close`, { counted_cash_cents: 100 })).status).toBe(401);

  const owner = await staff(browser, OWNER);
  const kitchenRole = ((await api(owner, 'GET', '/roles')).body['roles'] as { id: string; key: string; permissions: string[] }[]).find(
    (role) => role.key === 'kitchen',
  );
  const granted = kitchenRole?.permissions ?? [];
  const replace = async (permissions: string[]) =>
    api(owner, 'PUT', `/roles/${String(kitchenRole?.id)}/permissions`, { permissions }, randomUUID(), await pinConfirmation(owner));

  /** By default the kitchen may not manage shifts. A venue may have granted it, so the default is set for this test. */
  const hadShifts = granted.includes('shifts.manage');
  if (hadShifts) expect((await replace(granted.filter((key) => key !== 'shifts.manage'))).status).toBe(200);
  try {
    const kitchen = await staff(browser, KITCHEN);
    expect((await api(kitchen, 'GET', '/shifts/current')).status).toBe(403);
    expect((await api(kitchen, 'POST', '/shifts', { float_cents: 100 })).status).toBe(403);
    expect((await api(kitchen, 'POST', `/shifts/${randomUUID()}/close`, { counted_cash_cents: 100 })).status).toBe(403);
  } finally {
    if (hadShifts) expect((await replace(granted)).status).toBe(200);
  }
});

test('a shift opens with a float, shows live totals by method and closes with the exact cash', async ({ browser }) => {
  const owner = await staff(browser, OWNER);
  expect(await current(owner)).toBeNull();

  expect((await api(owner, 'POST', '/shifts', { float_cents: -1 })).status).toBe(400);
  expect((await api(owner, 'POST', '/shifts', { float_cents: 10.5 })).status).toBe(400);
  const key = randomUUID();
  const opened = await api(owner, 'POST', '/shifts', { float_cents: 10000 }, key);
  expect(opened.status).toBe(201);
  expect(opened.body).toMatchObject({ status: 'open', float_cents: 10000, expected_cash_cents: 10000 });
  expect((await api(owner, 'POST', '/shifts', { float_cents: 10000 }, key)).body['id']).toBe(opened.body['id']);
  const second = await api(owner, 'POST', '/shifts', { float_cents: 5000 });
  expect(second.status).toBe(409);
  expect(second.body['error']['code']).toBe('shift_already_open');

  const customer = await guest(browser);
  const orderId = await placeOrder(customer, `Turno ${randomUUID().slice(0, 6)}`, 4);
  const bill = (await api(owner, 'GET', `/orders/${orderId}/bill`)).body;
  expect(bill['total_cents']).toBeGreaterThanOrEqual(900);
  const cash = await api(owner, 'POST', `/orders/${orderId}/payments`, { method: 'cash', amount_cents: 500 });
  expect(cash.status).toBe(201);
  expect((await api(owner, 'POST', `/orders/${orderId}/payments`, { method: 'card_terminal', amount_cents: 300 })).status).toBe(201);
  expect((await api(owner, 'POST', `/orders/${orderId}/comps`, { kind: 'amount', amount_cents: 100, reason: 'bar_error' })).status).toBe(201);
  expect((await api(owner, 'POST', `/payments/${String(cash.body['id'])}/refunds`, { amount_cents: 200, reason: 'Plato frío' })).status).toBe(201);

  await owner.reload();
  const live = await current(owner);
  expect(live).toMatchObject({
    id: opened.body['id'],
    status: 'open',
    expected_cash_cents: 10300,
    totals: { cash_cents: 500, card_terminal_cents: 300, comped_cents: 100, cash_refunded_cents: 200, card_terminal_refunded_cents: 0 },
  });

  const closeKey = randomUUID();
  const closed = await api(owner, 'POST', `/shifts/${String(opened.body['id'])}/close`, { counted_cash_cents: 10300 }, closeKey);
  expect(closed.status).toBe(200);
  expect(closed.body).toMatchObject({ status: 'closed', expected_cash_cents: 10300, counted_cash_cents: 10300, difference_cents: 0, note: null });
  expect((await api(owner, 'POST', `/shifts/${String(opened.body['id'])}/close`, { counted_cash_cents: 10300 }, closeKey)).body['id']).toBe(opened.body['id']);
  const again = await api(owner, 'POST', `/shifts/${String(opened.body['id'])}/close`, { counted_cash_cents: 10300 });
  expect(again.status).toBe(409);
  expect(again.body['error']['code']).toBe('shift_closed');
  expect((await api(owner, 'POST', `/shifts/${randomUUID()}/close`, { counted_cash_cents: 1 })).status).toBe(404);
  expect((await current(owner))?.['status']).toBe('closed');
  expect((await api(owner, 'POST', '/shifts', { float_cents: 100 })).status).toBe(409);
});

for (const [name, counted, difference] of [
  ['a shortage', 9800, -200],
  ['an overage', 10350, 350],
] as const) {
  test(`${name} needs a note to close`, async ({ browser }) => {
    const owner = await staff(browser, OWNER);
    const opened = await api(owner, 'POST', '/shifts', { float_cents: 10000 });
    const path = `/shifts/${String(opened.body['id'])}/close`;

    const refused = await api(owner, 'POST', path, { counted_cash_cents: counted });
    expect(refused.status).toBe(422);
    expect(refused.body['error']['code']).toBe('note_required');
    expect((await api(owner, 'POST', path, { counted_cash_cents: counted, note: 'x' })).status).toBe(400);
    expect((await current(owner))?.['status']).toBe('open');

    const closed = await api(owner, 'POST', path, { counted_cash_cents: counted, note: 'Cambio mal dado' });
    expect(closed.status).toBe(200);
    expect(closed.body).toMatchObject({ difference_cents: difference, note: 'Cambio mal dado', expected_cash_cents: 10000 });
  });
}

test('the owner opens and closes the shift from the console and it survives a refresh', async ({ browser }) => {
  const owner = await staff(browser, OWNER);
  await owner.goto('/console');
  const strip = owner.getByRole('region', { name: 'Turno' });
  await expect(strip.getByText('Sin turno abierto')).toBeVisible();

  await strip.getByRole('button', { name: 'Abrir turno' }).click();
  const opening = owner.getByRole('dialog', { name: 'Abrir turno' });
  await opening.getByLabel('Fondo de caja (€)').fill('100');
  await opening.getByRole('button', { name: 'Abrir turno con 100,00 €' }).click();
  await expect(strip.getByText('Turno abierto')).toBeVisible();
  await expect(strip.getByText('Fondo 100,00 €')).toBeVisible();

  await owner.reload();
  await expect(strip.getByText('Turno abierto')).toBeVisible();
  await expect(strip.getByText('Efectivo esperado 100,00 €')).toBeVisible();
  await owner.screenshot({ path: 'e2e/artifacts/shift-open.png' });

  await strip.getByRole('button', { name: 'Cerrar turno' }).click();
  const closing = owner.getByRole('dialog', { name: 'Cerrar turno' });
  await closing.getByLabel('Efectivo contado (€)').fill('96');
  await expect(closing.getByText('Diferencia −4,00 €')).toBeVisible();
  await expect(closing.getByRole('button', { name: 'Cerrar turno' })).toBeDisabled();
  await closing.getByLabel('Motivo de la diferencia').fill('Cambio mal dado');
  await closing.getByRole('button', { name: 'Cerrar turno' }).click();
  await owner.screenshot({ path: 'e2e/artifacts/shift-close-confirm.png' });
  await owner.getByRole('dialog', { name: '¿Cerrar el turno?' }).getByRole('button', { name: 'Sí, cerrar turno' }).click();
  await expect(strip.getByText('Turno cerrado')).toBeVisible();
  await expect(strip.getByText('Diferencia −4,00 €')).toBeVisible();
  await expect(strip.getByRole('button', { name: 'Abrir turno' })).toHaveCount(0);
});
