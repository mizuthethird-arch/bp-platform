import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';
import { runJob } from './helpers/jobs.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/** Signs in through the login page's API and opens a page of the panel. */
async function openPanel(browser: Browser, email: string, path: string): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await page.goto('/api/v1/menu');
  await page.evaluate(() => fetch('/api/v1/staff/auth/csrf'));
  expect((await post(page, '/staff/auth/login', { email, password: PASSWORD })).status).toBe(200);
  await page.goto(path);
  return page;
}

function post(page: Page, path: string, body: object) {
  return page.evaluate(
    async ([url, json]) => {
      const csrf = document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      const headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf };
      const response = await fetch(`/api/v1${url}`, { method: 'POST', headers, body: json });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    [path, JSON.stringify(body)] as const,
  );
}

/** Creates a supplier with one stock item that is under its minimum. */
async function newSupply(page: Page, name: string) {
  const supplier = await post(page, '/suppliers', { name: `Lonxa ${name}`, email: 'lonxa@example.test' });
  const item = { name, unit: 'g', min_level_milli: 3_000_000, supplier_id: supplier.body.id };
  expect((await post(page, '/stock/items', item)).status).toBe(201);
}

test('the owner orders, receives and prices an item in Compras', async ({ browser }) => {
  test.setTimeout(60_000);
  const page = await openPanel(browser, 'encargado@example.com', '/compras');
  const name = `Ameixa ${Date.now()}`;
  await newSupply(page, name);
  await page.reload();

  await page.getByRole('button', { name: `Crear pedido a Lonxa ${name}` }).click();
  const order = page.getByRole('region', { name: `Lonxa ${name}` });
  await order.getByRole('button', { name: 'Enviar por correo' }).click();
  await expect(order.getByText('Pedido enviado por correo.')).toBeVisible();
  await order.getByRole('button', { name: 'Recibir mercancía' }).click();
  await order.getByLabel(`Ha llegado de ${name} (kg)`).fill('4');
  await order.getByRole('button', { name: 'Guardar lo recibido' }).click();
  await expect(order.getByText('Llegó más de lo pedido')).toBeVisible();

  await page.getByRole('tab', { name: 'Precios' }).click();
  await page.getByLabel(`Precio de ${name} (€)`).fill('12,50');
  await page.getByRole('button', { name: `Guardar precio de ${name}` }).click();
  await expect(page.getByText(`Precio de ${name} guardado.`)).toBeVisible();

  await page.goto('/stock');
  await expect(page.getByRole('row', { name: new RegExp(name) }).getByText('4 kg')).toBeVisible();
});

test('the owner confirms an invoice read from a photo', async ({ browser }) => {
  const page = await openPanel(browser, 'encargado@example.com', '/compras');
  await page.getByRole('tab', { name: 'Facturas' }).click();
  await page
    .getByLabel('Foto o PDF de una factura')
    .setInputFiles({ name: 'factura.png', mimeType: 'image/png', buffer: Buffer.from(PNG, 'base64') });
  const form = page.getByRole('form', { name: 'Factura de proveedor' });
  await expect(form.getByLabel('Proveedor')).toHaveValue('Proveedor Dev SL');
  await expect(form.getByLabel('Total (€)')).toHaveValue('121,00');
  await form.getByLabel('Número de factura').fill(`E2E-${Date.now()}`);
  await form.getByRole('button', { name: 'Confirmar factura' }).click();
  await expect(form).toBeHidden();
  await expect(page.getByText('Confirmada').first()).toBeVisible();
});

test('the owner reads the margins and the prep list of tomorrow', async ({ browser }) => {
  const page = await openPanel(browser, 'encargado@example.com', '/informes/prevision');
  await page.getByLabel('Un equipo por línea').fill('Celta');
  await page.getByRole('button', { name: 'Guardar equipos' }).click();
  await expect(page.getByText('Equipos guardados.')).toBeVisible();
  await runJob('intel', 'weather-sync');
  await runJob('intel', 'forecast');
  await expect(async () => {
    await page.reload();
    await expect(page.getByText('Partido: Celta - Deportivo')).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await expect(page.getByText(/^Lluvia \d+ %/)).toBeVisible();

  await runJob('procurement', 'cost-refresh');
  await expect(async () => {
    await page.goto('/informes/margenes');
    await expect(page.getByText('Sin coste', { exact: true }).first()).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
});

test('a proposed translation waits for the owner in the dish editor', async ({ browser }) => {
  const page = await openPanel(browser, 'encargado@example.com', '/dashboard/carta');
  await page.getByRole('button', { name: /^Editar / }).first().click();
  const card = page.getByRole('region', { name: 'Textos propuestos' });
  await card.getByLabel('Qué texto').selectOption('Nota de preparación');
  await card.getByRole('button', { name: 'Proponer texto' }).click();
  await expect(card.getByLabel('Texto propuesto')).not.toHaveValue('');
  await card.getByRole('button', { name: 'Descartar texto' }).click();
  await expect(card.getByLabel('Texto propuesto')).toBeHidden();
});

test('a wrong barcode is refused in Stock, and a waiter has no access to Compras', async ({ browser }) => {
  const page = await openPanel(browser, 'encargado@example.com', '/stock');
  await page.getByLabel('Buscar por código de barras').fill('4006381333932');
  await page.keyboard.press('Enter');
  await expect(page.getByText('El código de barras no es válido.')).toBeVisible();

  const floor = await openPanel(browser, 'sala@example.com', '/compras');
  await expect(floor.getByRole('heading', { level: 1, name: 'Compras' })).toBeVisible();
  await expect(floor.getByRole('tab', { name: 'Precios' })).toHaveCount(0);
});
