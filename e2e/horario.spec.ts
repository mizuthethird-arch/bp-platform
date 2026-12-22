import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';
const PAGE = '/dashboard/horario';

async function signedIn(browser: Browser, email: string, viewport = { width: 1280, height: 900 }): Promise<Page> {
  const page = await (await browser.newContext({ viewport })).newPage();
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
  await page.goto(PAGE);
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

const card = (page: Page, name: string) => page.getByRole('region', { name });

test('the owner saves the hours, the order rules and a closure, and removes it', async ({ browser }) => {
  const page = await signedIn(browser, 'encargado@example.com');

  await card(page, 'Horario semanal').getByRole('button', { name: 'Guardar horario' }).click();
  await expect(page.getByText('Horario guardado.')).toBeVisible();

  const rules = card(page, 'Reglas de pedido');
  const prep = rules.getByLabel('Preparación mínima (minutos)');
  const before = await prep.inputValue();
  for (const value of ['35', before]) {
    await prep.fill(value);
    await rules.getByRole('button', { name: 'Guardar reglas' }).click();
    await expect(page.getByText('Reglas guardadas.')).toBeVisible();
    await page.reload();
    await expect(prep).toHaveValue(value);
  }

  const closures = card(page, 'Cierres especiales');
  const remove = closures.getByRole('button', { name: 'Quitar cierre del 15/08/2031' });
  await expect(closures.getByRole('button', { name: 'Añadir cierre' })).toBeVisible();
  if (await remove.isVisible()) await remove.click();
  await closures.getByLabel('Fecha').fill('2031-08-15');
  await closures.getByRole('button', { name: 'Añadir cierre' }).click();
  await expect(remove).toBeVisible();
  await closures.getByLabel('Fecha').fill('2031-08-15');
  await closures.getByRole('button', { name: 'Añadir cierre' }).click();
  await expect(closures.getByRole('alert')).toContainText('Revisa los datos');
  await remove.click();
  await expect(remove).toBeHidden();

  await closures.getByLabel('Fecha').fill('2020-01-01');
  await closures.getByRole('button', { name: 'Añadir cierre' }).click();
  await expect(closures.getByRole('alert')).toContainText('Revisa los datos');
});

test('a day with a break keeps both shifts', async ({ browser }) => {
  const page = await signedIn(browser, 'encargado@example.com');
  const { weekly } = (await api(page, 'GET', '/venue/hours')).body;
  const hours = card(page, 'Horario semanal');
  try {
    const add = hours.getByRole('button', { name: 'Añadir segundo turno el Martes' });
    await expect(hours.getByLabel('Martes abre', { exact: true })).toBeVisible();
    if (await add.isVisible()) await add.click();
    await hours.getByLabel('Martes abre', { exact: true }).fill('10:00');
    await hours.getByLabel('Martes cierra', { exact: true }).fill('14:00');
    await hours.getByLabel('Martes segundo turno abre').fill('19:00');
    await hours.getByLabel('Martes segundo turno cierra').fill('02:00');
    await hours.getByRole('button', { name: 'Guardar horario' }).click();
    await expect(page.getByText('Horario guardado.')).toBeVisible();
    await page.reload();
    await expect(hours.getByLabel('Martes segundo turno abre')).toHaveValue('19:00');
    await page.goto('/dashboard');
    await expect(page.getByText('10:00–14:00 · 19:00–02:00')).toBeVisible();
  } finally {
    const days = weekly.map(({ past_midnight, ...day }: Record<string, unknown>) => day);
    expect((await api(page, 'PUT', '/venue/hours', { days })).status).toBe(200);
  }
});

test('a pause reaches the history, and the floor, questions and test codes are saved', async ({ browser }) => {
  const page = await signedIn(browser, 'encargado@example.com');
  const stamp = Date.now().toString(36);

  expect((await api(page, 'POST', '/venue/pause', { duration: '15m', reason: `e2e ${stamp}` })).status).toBe(200);
  expect((await api(page, 'DELETE', '/venue/pause')).status).toBe(200);

  const floor = (await api(page, 'GET', '/tables')).body;
  const faqs = (await api(page, 'GET', '/venue/faqs/all')).body;
  await page.reload();
  await expect(card(page, 'Historial de pausas').getByText(`e2e ${stamp}`)).toBeVisible();

  try {
    const tables = card(page, 'Mesas y zonas');
    await tables.getByRole('button', { name: 'Añadir zona' }).click();
    const number = floor.zones.length + 1;
    await tables.getByLabel(`Nombre de la zona ${number}`).fill(`Zona ${stamp}`);
    await tables.getByRole('button', { name: `Añadir mesa a la zona ${number}` }).click();
    await tables.getByLabel(`Mesa 1 de la zona ${number}`, { exact: true }).fill(stamp);
    await tables.getByRole('button', { name: 'Guardar mesas' }).click();
    await expect(page.getByText('Mesas guardadas.')).toBeVisible();

    const questions = card(page, 'Preguntas frecuentes');
    await questions.getByRole('button', { name: 'Añadir pregunta' }).click();
    const row = faqs.faqs.length + 1;
    await questions.getByLabel(`Pregunta ${row}`, { exact: true }).fill(`Borrador ${stamp}`);
    await questions.getByLabel(`Respuesta ${row}`, { exact: true }).fill('Si.');
    await questions.getByLabel(`Publicada ${row}`, { exact: true }).uncheck();
    await questions.getByRole('button', { name: 'Guardar preguntas' }).click();
    await expect(page.getByText('Preguntas guardadas.')).toBeVisible();
    const published = await api(page, 'GET', '/venue/faqs');
    expect(JSON.stringify(published.body)).not.toContain(stamp);

    const codes = card(page, 'Códigos de demostración');
    await codes.getByLabel('Etiqueta').fill(`e2e ${stamp}`);
    await codes.getByRole('button', { name: 'Crear código' }).click();
    await expect(codes.getByRole('status')).toContainText('Código nuevo:');
    await expect(codes.getByText(`e2e ${stamp}`)).toBeVisible();

    await page.reload();
    await expect(tables.getByLabel(`Nombre de la zona ${number}`)).toHaveValue(`Zona ${stamp}`);
    await expect(questions.getByLabel(`Pregunta ${row}`, { exact: true })).toHaveValue(`Borrador ${stamp}`);
    await expect(codes.getByRole('status')).toHaveCount(0);
  } finally {
    expect((await api(page, 'PUT', '/tables', floor)).status).toBe(200);
    expect((await api(page, 'PUT', '/venue/faqs', faqs)).status).toBe(200);
  }
});

test('the floor staff have no access to the section or its data', async ({ browser }) => {
  const page = await signedIn(browser, 'sala@example.com');
  await expect(page.getByRole('heading', { name: /sin acceso/i })).toBeVisible();
  const statuses = [];
  for (const path of ['/venue/pauses', '/venue/closures', '/venue/faqs/all', '/demo-codes']) {
    statuses.push((await api(page, 'GET', path)).status);
  }
  expect(statuses).toEqual([403, 403, 403, 403]);
});

test('nobody without a session reads the history or the drafts', async ({ page }) => {
  await page.goto('/api/v1/menu');
  const statuses = await page.evaluate(async () => [
    (await fetch('/api/v1/venue/pauses', { credentials: 'omit' })).status,
    (await fetch('/api/v1/venue/faqs/all', { credentials: 'omit' })).status,
  ]);
  expect(statuses).toEqual([401, 401]);
});

test('the section fits a phone screen without horizontal scrolling', async ({ browser }) => {
  const page = await signedIn(browser, 'encargado@example.com', { width: 390, height: 844 });
  await expect(card(page, 'Códigos de demostración').getByRole('button', { name: 'Crear código' })).toBeVisible();
  await expect(card(page, 'Mesas y zonas').getByRole('button', { name: 'Guardar mesas' })).toBeVisible();
  const overflow = await page.evaluate(() => {
    const main = document.querySelector('main');
    return main ? main.scrollWidth - main.clientWidth : -1;
  });
  expect(overflow).toBe(0);
  await page.screenshot({ path: 'e2e/artifacts/horario-phone.png' });
});
