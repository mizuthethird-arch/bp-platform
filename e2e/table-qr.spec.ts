import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { ensureOpenShift } from './helpers/shift.ts';
import { keepBarOpen } from './helpers/open-all-day.ts';
import { closeContexts } from './helpers/close-contexts.ts';
import { openConsole } from './helpers/console.ts';

test.afterEach(closeContexts);

keepBarOpen();

const PUBLIC = 'https://public.bp.localhost';
const PASSWORD = 'Str0ng!Pass#1';
const OWNER = 'encargado@example.com';

interface Answer {
  status: number;
  body: Record<string, any>;
}

interface Zone {
  id?: string;
  name: string;
  tables: { id?: string; label: string; seats: number | null; is_active: boolean }[];
}

/** Calls the API from the page with its cookies, the CSRF token and a fresh Idempotency-Key. */
function api(page: Page, method: string, path: string, body?: object): Promise<Answer> {
  return page.evaluate(
    async ([verb, url, json, idempotency]) => {
      const csrf = () => document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      if (csrf() === '') await fetch('/api/v1/staff/auth/csrf');
      const response = await fetch(`/api/v1${url}`, {
        method: verb,
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf(), 'Idempotency-Key': idempotency },
        body: json || null,
      });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    [method, path, body ? JSON.stringify(body) : '', randomUUID()] as const,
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
  expect((await api(staff, 'DELETE', '/venue/pause')).status).toBe(200);
  return staff;
}

/** Runs with a table "4" in use, and leaves the floor as it was. */
async function withTableFour(browser: Browser, run: (staff: Page, tableId: string) => Promise<void>): Promise<void> {
  const staff = await owner(browser);
  const before = (await api(staff, 'GET', '/tables')).body['zones'] as Zone[];
  const four = before.flatMap((zone) => zone.tables).find((table) => table.label === '4');
  const table = { label: '4', seats: 4, ...four, is_active: true };
  const zones = four
    ? before.map((zone) => ({ ...zone, tables: zone.tables.map((old) => (old.label === '4' ? table : old)) }))
    : [...before, { name: `QR ${randomUUID().slice(0, 6)}`, tables: [table] }];
  try {
    const saved = await api(staff, 'PUT', '/tables', { zones });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const id = (saved.body['zones'] as Zone[]).flatMap((zone) => zone.tables).find((row) => row.label === '4')?.id;
    await run(staff, String(id));
  } finally {
    expect((await api(staff, 'PUT', '/tables', { zones: before })).status).toBe(200);
  }
}

async function createQr(staff: Page, tableId: string): Promise<string> {
  const created = await api(staff, 'POST', `/tables/${tableId}/qr`);
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const token = String(created.body['token']);
  expect(token).toMatch(/^[0-9a-f]{32}$/);
  expect(created.body).toEqual({ table_id: tableId, table_label: '4', token, url: `${PUBLIC}/carta#mesa=${token}` });
  return token;
}

async function orderBody(page: Page) {
  const menu = await api(page, 'GET', '/menu');
  const items = (menu.body['categories'] as { items: { is_available: boolean; variants: { id: string }[] }[] }[]).flatMap((category) => category.items);
  const variant = items.find((item) => item.is_available && item.variants.length > 0)?.variants[0]?.id;
  return { items: [{ variant_id: variant, qty: 1 }], customer_name: 'Mesa QR' };
}

const outcome = (answer: Answer) => [answer.status, answer.body['error']?.['code']];

test('a guest scans the QR of table 4, orders from the table and the console shows it', async ({ browser }) => {
  await withTableFour(browser, async (staff, tableId) => {
    const token = await createQr(staff, tableId);
    const guest = await visitor(browser);
    const table = await api(guest, 'GET', `/qr/${token}`);
    expect(table.status).toBe(200);
    expect(table.body).toMatchObject({ table_id: tableId, table_label: '4' });

    await guest.goto(`${PUBLIC}/carta#mesa=${token}`);
    await expect(guest.getByText('Mesa 4', { exact: true })).toBeVisible();
    await expect(guest).toHaveURL(`${PUBLIC}/carta`);
    const add = guest.locator('button[data-add]:not([disabled])').first();
    await expect(add).toBeVisible({ timeout: 8000 });
    await add.click();
    await guest.locator('[data-island="cart"] a').click();
    await expect(guest.getByRole('heading', { name: 'Para la mesa 4' })).toBeVisible();
    await expect(guest.getByText('Hora de recogida')).toHaveCount(0);
    await expect(guest.getByText('Pago al recoger')).toHaveCount(0);

    await staff.goto('/console');
    await expect(staff.getByText('En línea')).toBeVisible();
    const name = `Mesa ${randomUUID().slice(0, 6)}`;
    await guest.getByLabel('Nombre').fill(name);
    await guest.getByRole('button', { name: 'Hacer el pedido' }).click();
    await expect(guest.getByText('¡Marchando para la mesa 4!')).toBeVisible();
    await expect(guest.getByRole('link', { name: 'Pedir algo más' })).toBeVisible();

    const card = staff.getByRole('region', { name: 'Nuevos' }).getByRole('article').filter({ hasText: name });
    await expect(card).toBeVisible({ timeout: 5000 });
    await expect(card.getByText('Mesa 4', { exact: true })).toBeVisible();

    await guest.locator('a[href*="/pedido?id="]').click();
    await expect(guest).toHaveURL(/\/pedido\?id=[^#]+#[0-9a-f]{32}$/);
    await expect(guest.getByText('Mesa 4').first()).toBeVisible();
  });
});

test('a new QR ends the old one, on both routes and on its page', async ({ browser }) => {
  await withTableFour(browser, async (staff, tableId) => {
    const old = await createQr(staff, tableId);
    const current = await createQr(staff, tableId);
    expect(current).not.toBe(old);
    const guest = await visitor(browser);
    const order = await orderBody(guest);
    expect(outcome(await api(guest, 'GET', `/qr/${old}`))).toEqual([410, 'qr_rotated']);
    expect(outcome(await api(guest, 'POST', `/qr/${old}/orders`, order))).toEqual([410, 'qr_rotated']);
    expect((await api(guest, 'GET', `/qr/${current}`)).status).toBe(200);

    await guest.goto(`${PUBLIC}/carta#mesa=${old}`);
    await expect(guest.getByRole('alert')).toContainText('Este QR ya no es válido');
    await expect(guest.getByText('Mesa 4', { exact: true })).toHaveCount(0);
  });
});

test('a forged QR is not found, and only staff with the permission create one', async ({ browser }) => {
  await withTableFour(browser, async (_staff, tableId) => {
    const guest = await visitor(browser);
    const order = await orderBody(guest);
    for (const token of [randomUUID().replaceAll('-', ''), 'not-a-token']) {
      expect(outcome(await api(guest, 'GET', `/qr/${token}`))).toEqual([404, 'not_found']);
      expect(outcome(await api(guest, 'POST', `/qr/${token}/orders`, order))).toEqual([404, 'not_found']);
    }
    expect((await api(guest, 'POST', `/tables/${tableId}/qr`)).status).toBe(401);
    const login = { email: 'sala@example.com', password: PASSWORD, remember_device: false };
    expect((await api(guest, 'POST', '/staff/auth/login', login)).status).toBe(200);
    expect((await api(guest, 'POST', `/tables/${tableId}/qr`)).status).toBe(403);
  });
});

test('a table order is refused while orders are paused, and when it names its own table', async ({ browser }) => {
  await withTableFour(browser, async (staff, tableId) => {
    const token = await createQr(staff, tableId);
    const guest = await visitor(browser);
    const order = await orderBody(guest);
    expect((await api(guest, 'POST', `/qr/${token}/orders`, { ...order, table_id: tableId })).status).toBe(400);
    expect((await api(staff, 'POST', '/venue/pause', { duration: '15m', reason: 'e2e mesa' })).status).toBe(200);
    try {
      await expect
        .poll(async () => outcome(await api(guest, 'POST', `/qr/${token}/orders`, order)), { timeout: 5000 })
        .toEqual([409, 'not_accepting_orders']);
    } finally {
      expect((await api(staff, 'DELETE', '/venue/pause')).status).toBe(200);
    }
  });
});

test('a table sees its running bill and calls the staff, and the console shows each call until it is attended', async ({
  browser,
}) => {
  await withTableFour(browser, async (staff, tableId) => {
    const token = await createQr(staff, tableId);
    const guest = await visitor(browser);
    const order = await orderBody(guest);
    expect((await api(guest, 'POST', `/qr/${token}/orders`, order)).status).toBe(201);
    const bill = await api(guest, 'GET', `/qr/${token}/bill`);
    expect(bill.status, JSON.stringify(bill.body)).toBe(200);
    expect(bill.body).toMatchObject({ table_label: '4' });
    expect(bill.body['total_cents']).toBeGreaterThan(bill.body['paid_cents']);

    await openConsole(staff);
    await guest.goto(`${PUBLIC}/carta#mesa=${token}`);
    await expect(guest.getByText('Ya en la mesa')).toBeVisible();
    await expect(guest.getByText(bill.body['lines'][0].name).first()).toBeVisible();

    await guest.getByRole('button', { name: 'Llamar al camarero' }).click();
    await expect(guest.getByText('Aviso enviado')).toBeVisible();
    const waiter = staff.getByRole('button', { name: 'Atendido: Mesa 4: llama al camarero' });
    await expect(waiter).toBeVisible({ timeout: 10_000 });
    await guest.getByRole('button', { name: 'Pedir la cuenta' }).click();
    await expect(guest.getByText('Te traemos la cuenta')).toBeVisible();
    await expect(staff.getByRole('button', { name: 'Atendido: Mesa 4: pide la cuenta' })).toBeVisible({ timeout: 10_000 });
    await waiter.click();
    await expect(waiter).toBeHidden();
  });
});

test('a dead or a forged QR gives no bill and no call', async ({ browser }) => {
  await withTableFour(browser, async (staff, tableId) => {
    const old = await createQr(staff, tableId);
    await createQr(staff, tableId);
    const guest = await visitor(browser);
    for (const [token, refusal] of [
      [old, [410, 'qr_rotated']],
      [randomUUID().replaceAll('-', ''), [404, 'not_found']],
    ] as const) {
      expect(outcome(await api(guest, 'GET', `/qr/${token}/bill`))).toEqual(refusal);
      expect(outcome(await api(guest, 'POST', `/qr/${token}/calls`, { kind: 'waiter' }))).toEqual(refusal);
    }
  });
});
