import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';

async function signedIn(browser: Browser, email: string): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await page.goto('/api/v1/menu');
  const status = await page.evaluate(
    async ([body]) => {
      await fetch('/api/v1/staff/auth/csrf');
      const csrf = document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      const headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf };
      return (await fetch('/api/v1/staff/auth/login', { method: 'POST', headers, body })).status;
    },
    [JSON.stringify({ email, password: PASSWORD })],
  );
  expect(status).toBe(200);
  return page;
}

/** Calls the API with the page's session, as the panel does. */
function api(page: Page, method: string, path: string, body?: object, key = '') {
  return page.evaluate(
    async ([verb, url, json, idempotencyKey]) => {
      const csrf = document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf };
      if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
      const response = await fetch(url, { method: verb, headers, body: json || undefined });
      return { status: response.status, body: await response.json().catch(() => null) };
    },
    [method, `/api/v1${path}`, body ? JSON.stringify(body) : '', key] as const,
  );
}

test('the owner ticks the shopping list, changes an amount and shares a read-only link', async ({ browser }) => {
  const run = Date.now().toString(36);
  const item = `Pulpo ${run}`;
  const page = await signedIn(browser, 'encargado@example.com');
  const created = await api(page, 'POST', '/stock/items', { name: item, unit: 'g', min_level_milli: 3_000_000 });
  expect(created.status).toBe(201);

  await page.goto('/stock');
  await page.getByRole('tab', { name: 'Lista de compra' }).click();
  const row = page.getByRole('row', { name: new RegExp(item) });
  await expect(row).toContainText('Sin proveedor');
  await expect(row.getByLabel(`Comprar de ${item} (kg)`)).toHaveValue('3');

  await row.getByLabel(`Comprar de ${item} (kg)`).fill('4,5');
  await row.getByLabel(`Comprar de ${item} (kg)`).blur();
  await expect(page.getByText('Cantidad guardada.')).toBeVisible();
  await row.getByRole('checkbox', { name: `${item} comprado` }).click();
  await expect(row.getByRole('checkbox', { name: `${item} comprado` })).toBeChecked();

  const { body } = await api(page, 'GET', '/shopping-list');
  const line = body.lines.find((entry: { name: string }) => entry.name === item);
  expect(line).toMatchObject({ quantity_milli: 4_500_000, bought: true, on_hand_milli: 0 });

  await page.getByRole('button', { name: 'Compartir lista' }).click();
  const link = await page.getByLabel('Enlace de solo lectura').inputValue();
  expect(link).toMatch(/\/lista-compra#[A-Za-z0-9_-]+$/);

  const stranger = await (await browser.newContext()).newPage();
  await stranger.goto(link);
  await expect(stranger.getByRole('heading', { level: 1, name: 'Lista de compra' })).toBeVisible();
  const shared = stranger.getByRole('row', { name: new RegExp(item) });
  await expect(shared).toContainText('4,5 kg');
  await expect(shared).toContainText('Comprado');
  await expect(stranger.getByRole('checkbox')).toHaveCount(0);

  await stranger.goto('/lista-compra#no-such-link');
  await expect(stranger.getByText('Este enlace no existe. Pide uno nuevo al bar.')).toBeVisible();
});

test('an item back at its minimum leaves the list and loses its tick', async ({ browser }) => {
  const run = Date.now().toString(36);
  const page = await signedIn(browser, 'encargado@example.com');
  const created = await api(page, 'POST', '/stock/items', { name: `Pan ${run}`, unit: 'unit', min_level_milli: 2_000 });
  const id = String(created.body.id);
  expect((await api(page, 'PATCH', `/shopping-list/items/${id}`, { bought: true })).status).toBe(200);
  const entrada = await api(page, 'POST', '/stock/movements', { stock_item_id: id, kind: 'in', quantity_milli: 2_000 }, randomUUID());
  expect(entrada.status).toBe(201);
  const after = await api(page, 'GET', '/shopping-list');
  expect(after.body.lines.some((line: { stock_item_id: string }) => line.stock_item_id === id)).toBe(false);
  expect((await api(page, 'PATCH', `/shopping-list/items/${id}`, { bought: true })).status).toBe(404);
});

test('floor staff are refused, a write needs the CSRF token and a shared read needs a real link', async ({ browser }) => {
  const floor = await signedIn(browser, 'sala@example.com');
  expect((await api(floor, 'GET', '/shopping-list')).status).toBe(403);
  expect((await api(floor, 'POST', '/shopping-list/share')).status).toBe(403);

  const owner = await signedIn(browser, 'encargado@example.com');
  const status = await owner.evaluate(async () => (await fetch('/api/v1/shopping-list/share', { method: 'POST' })).status);
  expect(status).toBe(403);

  const stranger = await (await browser.newContext()).newPage();
  await stranger.goto('/api/v1/menu');
  const answers = await stranger.evaluate(async () => [
    (await fetch('/api/v1/shopping-list')).status,
    (await fetch('/api/v1/share/never-created')).status,
  ]);
  expect(answers).toEqual([401, 404]);
});
