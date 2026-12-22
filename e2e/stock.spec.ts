import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';
const PAGE = '/stock';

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
function api(page: Page, method: string, path: string, body?: object) {
  return page.evaluate(
    async ([verb, url, json]) => {
      const csrf = document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      const response = await fetch(url, {
        method: verb,
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
        body: json || undefined,
      });
      return { status: response.status, body: await response.json().catch(() => null) };
    },
    [method, `/api/v1${path}`, body ? JSON.stringify(body) : ''] as const,
  );
}

test('the owner adds a supplier and a stock item, edits it and sees it under its minimum', async ({ browser }) => {
  const run = Date.now().toString(36);
  const supplier = `Mariscos ${run}`;
  const item = `Pulpo ${run}`;
  const page = await signedIn(browser, 'encargado@example.com');
  await page.goto(PAGE);
  await expect(page.getByRole('heading', { level: 1, name: 'Stock' })).toBeVisible();

  await page.getByRole('tab', { name: 'Proveedores' }).click();
  await page.getByRole('button', { name: 'Nuevo proveedor' }).click();
  const supplierForm = page.getByRole('form', { name: 'Nuevo proveedor' });
  await supplierForm.getByLabel('Nombre').fill(supplier);
  await supplierForm.getByLabel('Teléfono').fill('+34 986 123 114');
  await supplierForm.getByLabel('Correo').fill('pedidos@rias.test');
  await supplierForm.getByRole('button', { name: 'Guardar proveedor' }).click();
  await expect(page.getByRole('cell', { name: supplier })).toBeVisible();

  await page.getByRole('button', { name: 'Nuevo proveedor' }).click();
  await page.getByRole('form', { name: 'Nuevo proveedor' }).getByLabel('Nombre').fill(supplier.toUpperCase());
  await page.getByRole('button', { name: 'Guardar proveedor' }).click();
  await expect(page.getByText('Ya hay un proveedor con ese nombre.')).toBeVisible();
  await page.getByRole('button', { name: 'Cancelar' }).click();

  await page.getByRole('tab', { name: 'Inventario' }).click();
  await page.getByRole('button', { name: 'Nuevo artículo' }).click();
  const itemForm = page.getByRole('form', { name: 'Nuevo artículo' });
  await itemForm.getByLabel('Nombre').fill(item);
  await itemForm.getByLabel('Unidad').selectOption('g');
  await itemForm.getByLabel('Mínimo (kg)').fill('3');
  await itemForm.getByLabel('Proveedor').selectOption({ label: supplier });
  await itemForm.getByRole('button', { name: 'Guardar' }).click();
  const row = page.getByRole('row', { name: new RegExp(item) });
  await expect(row).toContainText('0 kg');
  await expect(row).toContainText('3 kg');
  await expect(row).toContainText('Bajo mínimo');

  await expect(row).toContainText('Bajo mínimo');
  await row.getByRole('button', { name: `Editar ${item}` }).click();
  const drawer = page.getByRole('dialog', { name: item });
  await expect(drawer.getByText('Ningún plato lo usa todavía.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await row.getByRole('button', { name: `Editar ${item}` }).click();
  const editForm = page.getByRole('form', { name: 'Editar artículo' });
  await editForm.getByLabel('Mínimo (kg)').fill('0');
  await editForm.getByRole('button', { name: 'Guardar' }).click();
  await expect(row).toContainText('OK');
  await expect(page.getByRole('dialog')).toBeHidden();

  await page.getByRole('button', { name: 'Nuevo artículo' }).click();
  await page.getByRole('form', { name: 'Nuevo artículo' }).getByLabel('Nombre').fill(item.toLowerCase());
  await page.getByRole('form', { name: 'Nuevo artículo' }).getByLabel('Mínimo (ud)').fill('1');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('Ya hay un artículo con ese nombre.')).toBeVisible();

  const { body } = await api(page, 'GET', '/stock');
  const saved = body.items.find((entry: { name: string }) => entry.name === item);
  expect(saved).toMatchObject({ unit: 'g', min_level_milli: 0, on_hand_milli: 0, tracking: true });
});

test('Hacer recuento opens the count tab', async ({ browser }) => {
  const page = await signedIn(browser, 'encargado@example.com');
  await page.goto(PAGE);
  await page.getByRole('button', { name: 'Hacer recuento' }).click();
  await expect(page.getByRole('tab', { name: 'Recuento' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: 'Hacer recuento' })).toBeHidden();
});

test('floor staff without a stock permission get no access and the API refuses them', async ({ browser }) => {
  const page = await signedIn(browser, 'sala@example.com');
  expect((await api(page, 'GET', '/stock')).status).toBe(403);
  expect((await api(page, 'POST', '/suppliers', { name: 'Nope' })).status).toBe(403);
  await page.goto(PAGE);
  await expect(page.getByRole('heading', { level: 1, name: 'Stock' })).toBeHidden();
});

test('the API refuses a write without the CSRF token and an anonymous read', async ({ browser }) => {
  const page = await signedIn(browser, 'encargado@example.com');
  const status = await page.evaluate(async () => {
    const response = await fetch('/api/v1/suppliers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Sin token' }),
    });
    return response.status;
  });
  expect(status).toBe(403);
  const stranger = await (await browser.newContext()).newPage();
  await stranger.goto('/api/v1/menu');
  expect(await stranger.evaluate(async () => (await fetch('/api/v1/stock')).status)).toBe(401);
});
