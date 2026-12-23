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

test('the owner orders, sends, receives and prices an item in Compras', async ({ browser }) => {
  test.setTimeout(60_000);
  const page = await openPanel(browser, 'encargado@example.com', '/compras');
  const name = `Ameixa ${Date.now()}`;
  await newSupply(page, name);

  await page.getByRole('button', { name: 'Crear desde lista de la compra' }).click();
  await page.getByLabel('Proveedor').selectOption(`Lonxa ${name}`);
  await page.getByRole('button', { name: 'Crear borrador' }).click();
  await expect(page.getByText('Borrador creado')).toBeVisible();
  const order = page.getByRole('row', { name: new RegExp(name) });
  await expect(order.getByText('Borrador')).toBeVisible();

  await order.getByRole('button', { name: /^Enviar PC-/ }).click();
  await expect(page.getByRole('region', { name: 'Mensaje al proveedor' })).toContainText(name);
  await page.getByLabel('Canal').selectOption('Email');
  await page.getByRole('button', { name: 'Enviar pedido' }).click();
  await expect(order.getByText('Enviado · Email')).toBeVisible();

  await order.getByRole('button', { name: /^Recibir PC-/ }).click();
  await page.getByLabel(`Recibido de ${name} (kg)`).fill('4');
  await page.getByRole('button', { name: 'Confirmar recepción' }).click();
  await expect(order.getByText('Recibido con diferencias')).toBeVisible();
  await order.getByRole('button', { name: /^Ver PC-/ }).click();
  await expect(page.getByText('Llegó más de lo pedido')).toBeVisible();

  await page.goto('/compras/precios');
  await page.getByLabel(`Precio de ${name} (€)`).fill('12,50');
  await page.getByRole('button', { name: `Guardar precio de ${name}` }).click();
  await expect(page.getByText(`Precio de ${name} guardado.`)).toBeVisible();

  await page.goto('/stock');
  await expect(page.getByRole('row', { name: new RegExp(name) }).getByText('4 kg')).toBeVisible();
});

test('the owner checks an invoice beside its photo, accepts it and rejects another', async ({ browser }) => {
  const page = await openPanel(browser, 'encargado@example.com', '/compras/facturas');
  const upload = () =>
    page
      .getByLabel('Subir factura')
      .setInputFiles({ name: 'factura.png', mimeType: 'image/png', buffer: Buffer.from(PNG, 'base64') });
  const form = page.getByRole('form', { name: 'Factura de proveedor' });

  await upload();
  await expect(form.getByLabel('Proveedor', { exact: true })).toHaveValue('Proveedor Dev SL');
  await expect(form.getByLabel('Total', { exact: true })).toHaveValue('121,00');
  const photo = page.getByRole('img', { name: 'Foto de la factura' });
  await expect.poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await form.getByLabel('Nº factura').fill(`E2E-${Date.now()}`);
  await form.getByRole('button', { name: 'Aceptar y contabilizar' }).click();
  await expect(form).toBeHidden();
  const inbox = page.getByRole('region', { name: 'Bandeja' });
  await expect(inbox.getByText('Aceptada').first()).toBeVisible();

  await upload();
  await form.getByRole('button', { name: 'Rechazar' }).click();
  await expect(form).toBeHidden();
  await expect(inbox.getByText('Rechazada').first()).toBeVisible();
});

test('the owner follows a team, reads the forecast of the week and the margins', async ({ browser }) => {
  test.setTimeout(60_000);
  const page = await openPanel(browser, 'encargado@example.com', '/informes/prevision');
  await page.getByRole('button', { name: 'Equipos que seguir' }).click();
  const teams = page.getByRole('form', { name: 'Calendario de fútbol' });
  await expect(teams).toBeVisible();
  if ((await teams.getByRole('button', { name: 'Quitar Celta' }).count()) === 0) {
    await teams.getByLabel('Añadir equipo').fill('Celta');
    await teams.getByRole('button', { name: 'Añadir', exact: true }).click();
  }
  await teams.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('Equipos guardados')).toBeVisible();

  await runJob('intel', 'weather-sync');
  await page.getByRole('button', { name: 'Recalcular' }).click();
  await expect(page.getByText('Previsión recalculada.')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Partido: Celta - Deportivo')).toBeVisible();
  await expect(page.getByText(/^Lluvia \d+ %/)).toBeVisible();
  const week = page.getByRole('region', { name: /^Raciones previstas · semana \d+$/ });
  await expect(week.getByRole('listitem')).toHaveCount(7);
  await expect(page.getByRole('region', { name: /^Lista de preparación · mañana/ })).toBeVisible();

  await runJob('procurement', 'cost-refresh');
  await expect(async () => {
    await page.goto('/informes/margenes');
    await expect(page.getByText('Sin coste', { exact: true }).first()).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
});

test('a proposed text waits for the owner in the assistant', async ({ browser }) => {
  const page = await openPanel(browser, 'encargado@example.com', '/dashboard/carta');
  await page.getByRole('table').getByRole('button', { name: /^Editar / }).first().click();
  await page.getByRole('link', { name: 'Abrir el Asistente IA' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Asistente IA' })).toBeVisible();
  await page.getByLabel('Qué necesitas').selectOption('Nota de preparación');
  await page.getByRole('button', { name: 'Generar borrador' }).click();
  const draft = page.getByRole('region', { name: /^Nota de preparación · / }).first();
  await draft.getByRole('button', { name: 'Rechazar' }).click();
  const reason = `muy largo ${Date.now()}`;
  await draft.getByLabel('Motivo (opcional)').fill(reason);
  await draft.getByRole('button', { name: 'Rechazar texto' }).click();
  await expect(page.getByText(`Rechazado · ${reason}`)).toBeVisible();
  await page.reload();
  await expect(page.getByText(`Rechazado · ${reason}`)).toBeVisible();
});

test('a wrong barcode is refused in Stock, and a waiter has no access to Compras', async ({ browser }) => {
  const page = await openPanel(browser, 'encargado@example.com', '/stock');
  await page.getByLabel('Buscar por código de barras').fill('4006381333932');
  await page.keyboard.press('Enter');
  await expect(page.getByText('El código de barras no es válido.')).toBeVisible();

  const floor = await openPanel(browser, 'sala@example.com', '/compras');
  await expect(floor.getByRole('heading', { level: 1, name: 'Sin acceso' })).toBeVisible();
});
