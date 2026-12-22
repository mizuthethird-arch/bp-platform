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

/** A stock item named for this run, so reruns never clash on the name. */
async function newItem(page: Page, name: string, unit: string): Promise<string> {
  const res = await api(page, 'POST', '/stock/items', { name, unit, min_level_milli: 0 });
  expect(res.status).toBe(201);
  return String(res.body.id);
}

/** The first dish of the carta with its admin detail. */
async function firstDish(page: Page): Promise<{ id: string; name: string; variants: { id: string; name: string }[] }> {
  const carta = await api(page, 'GET', '/admin/products');
  const id = String(carta.body.items[0].id);
  const detail = await api(page, 'GET', `/admin/products/${id}`);
  return { id, name: String(detail.body.name), variants: detail.body.variants };
}

test('the owner sets the recipe of a dish in its editor and Stock shows where each item is used', async ({ browser }) => {
  test.setTimeout(60_000);
  const page = await signedIn(browser, 'encargado@example.com');
  const run = String(Date.now());
  const pulpo = `Pulpo e2e ${run}`;
  const aceite = `Aceite e2e ${run}`;
  await newItem(page, pulpo, 'g');
  await newItem(page, aceite, 'ml');
  const dish = await firstDish(page);
  await api(page, 'PUT', `/products/${dish.id}/recipe`, { product_name: dish.name, lines: [] });

  await page.goto('/dashboard/carta');
  await page.getByRole('button', { name: `Editar ${dish.name}` }).click();
  const card = page.getByRole('region', { name: 'Receta · descuento de stock' });
  await expect(card.getByText('Este plato aún no descuenta stock.')).toBeVisible();

  await card.getByRole('button', { name: 'Añadir ingrediente' }).click();
  await card.getByLabel('Artículo de la fila 1').selectOption({ label: pulpo });
  await card.getByLabel('Cantidad de la fila 1').fill('250');
  await expect(card.getByRole('row').nth(1).getByText('g', { exact: true })).toBeVisible();
  await card.getByRole('button', { name: 'Añadir ingrediente' }).click();
  await card.getByLabel('Artículo de la fila 2').selectOption({ label: aceite });
  await card.getByLabel('Cantidad de la fila 2').fill('0');
  await card.getByRole('button', { name: 'Guardar receta' }).click();
  await expect(card.getByRole('alert')).toHaveText('La cantidad es un número mayor que 0, como 250 o 0,5.');
  await card.getByLabel('Cantidad de la fila 2').fill('10,5');
  await card.getByRole('button', { name: 'Guardar receta' }).click();
  await expect(card.getByText('Receta guardada.')).toBeVisible();

  const saved = await api(page, 'GET', `/products/${dish.id}/recipe`);
  expect(saved.status).toBe(200);
  expect(saved.body.lines).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: pulpo, unit: 'g', quantity_milli: 250_000, variant_id: dish.variants[0]?.id }),
      expect.objectContaining({ name: aceite, unit: 'ml', quantity_milli: 10_500 }),
    ]),
  );

  await page.reload();
  await page.getByRole('button', { name: `Editar ${dish.name}` }).click();
  await expect(card.getByLabel('Cantidad de la fila 1')).not.toHaveValue('');
  await expect(card.getByRole('row')).toHaveCount(3);

  await page.goto(PAGE);
  await expect(page.getByRole('row', { name: new RegExp(pulpo) })).toContainText(dish.name);

  await api(page, 'PUT', `/products/${dish.id}/recipe`, { product_name: dish.name, lines: [] });
  await page.reload();
  await expect(page.getByRole('row', { name: new RegExp(pulpo) })).not.toContainText(dish.name);
});

test('the API refuses an archived item, the same item twice and floor staff', async ({ browser }) => {
  const page = await signedIn(browser, 'encargado@example.com');
  const run = String(Date.now());
  const id = await newItem(page, `Viejo e2e ${run}`, 'g');
  await api(page, 'PATCH', `/stock/items/${id}`, { archived: true });
  const dish = await firstDish(page);
  const variant = String(dish.variants[0]?.id);
  const archived = await api(page, 'PUT', `/products/${dish.id}/recipe`, {
    product_name: dish.name,
    lines: [{ variant_id: variant, stock_item_id: id, quantity_milli: 1 }],
  });
  expect(archived.status).toBe(422);
  expect(archived.body.error.code).toBe('unknown_item');
  const live = await newItem(page, `Doble e2e ${run}`, 'g');
  const line = { variant_id: variant, stock_item_id: live, quantity_milli: 1 };
  const twice = await api(page, 'PUT', `/products/${dish.id}/recipe`, { product_name: dish.name, lines: [line, line] });
  expect(twice.status).toBe(400);

  const sala = await signedIn(browser, 'sala@example.com');
  expect((await api(sala, 'GET', `/products/${dish.id}/recipe`)).status).toBe(403);
  expect((await api(sala, 'PUT', `/products/${dish.id}/recipe`, { product_name: 'x', lines: [] })).status).toBe(403);
  await sala.goto('/api/v1/menu');
  const anonymous = await sala.evaluate(async (url) => {
    const response = await fetch(url, { credentials: 'omit' });
    return response.status;
  }, `/api/v1/products/${dish.id}/recipe`);
  expect(anonymous).toBe(401);
});
