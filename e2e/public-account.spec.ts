import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { exportUrlFor } from './helpers/customers-db.ts';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';

async function call(page: Page, method: string, path: string, body?: object): Promise<{ status: number; body: any }> {
  return page.evaluate(
    async ([verb, url, json]) => {
      const csrf = () => document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      if (csrf() === '') await fetch('/api/v1/staff/auth/csrf');
      const response = await fetch(`/api/v1${url}`, { method: verb, cache: 'no-store', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf() }, body: json || null });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    [method, path, body ? JSON.stringify(body) : ''] as const,
  );
}

const openAllDay = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, is_open: true, opens_at: '06:00', closes_at: '05:59' }));

async function withOpenBar(browser: Browser, run: () => Promise<void>): Promise<void> {
  const staff = await (await browser.newContext()).newPage();
  await staff.goto('/login');
  expect((await call(staff, 'POST', '/staff/auth/login', { email: 'encargado@example.com', password: PASSWORD })).status).toBe(200);
  const before = await call(staff, 'GET', '/venue/hours');
  expect((await call(staff, 'PUT', '/venue/hours', { days: openAllDay })).status).toBe(200);
  try {
    await run();
  } finally {
    const original = (before.body['weekly'] as Record<string, unknown>[]).map(({ past_midnight: _past, ...day }) => day);
    expect((await call(staff, 'PUT', '/venue/hours', { days: original })).status).toBe(200);
  }
}

async function register(page: Page, name: string): Promise<string> {
  const email = `t157-${randomUUID()}@example.com`;
  await page.goto('/entrar');
  await page.getByRole('button', { name: '¿No tienes cuenta? Créala' }).click();
  await page.getByLabel('Nombre').fill(name);
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña').fill(PASSWORD);
  await page.getByRole('checkbox').first().check();
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page).toHaveURL(/\/cuenta$/);
  return email;
}

test('the account page sends a visitor to sign in and back to where they were', async ({ page }) => {
  await page.goto('/cuenta?v=pedidos');
  await expect(page).toHaveURL(/\/entrar\?next=%2Fcuenta%3Fv%3Dpedidos$/);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  await page.getByLabel('Correo electrónico').fill('nobody@example.com');
  await page.getByLabel('Contraseña').fill('wrong-password-1');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('alert')).toHaveText('Correo o contraseña incorrectos.');
});

test('a customer registers, orders, repeats the order, changes preferences and signs out clean', async ({ browser, page }) => {
  await withOpenBar(browser, async () => {
    const email = await register(page, 'T157 Lucía');
    await expect(page.getByRole('heading', { name: 'Cuenta' })).toBeVisible();
    await expect(page.getByText(email).first()).toBeVisible();

    await page.goto('/carta');
    const add = page.locator('button[data-add]:not([disabled])').first();
    await expect(add).toBeVisible({ timeout: 8000 });
    await add.click();
    await page.locator('[data-island="cart"] a').click();
    await expect(page.getByLabel(/^Nombre$/)).toHaveValue('T157 Lucía');
    await page.getByRole('button', { name: 'Hacer el pedido' }).click();
    await expect(page).toHaveURL(/\/pedido\?id=/);

    await page.goto('/cuenta?v=pedidos');
    await expect(page.locator('.list .line')).toHaveCount(1);
    await page.getByRole('button', { name: 'Repetir' }).click();
    await expect(page.getByRole('status')).toContainText('Hemos puesto el pedido en tu carrito.');
    const cart = await page.evaluate(() => JSON.parse(sessionStorage.getItem('bp-cart') ?? '[]') as unknown[]);
    expect(cart).toHaveLength(1);

    await page.goto('/cuenta?v=datos');
    await page.getByLabel('Avisarme cuando esté listo').check();
    await page.getByLabel('Gluten').check();
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByRole('status')).toHaveText('Preferencias guardadas');
    await page.reload();
    await expect(page.getByLabel('Gluten')).toBeChecked();
    await expect(page.getByLabel('Avisarme cuando esté listo')).toBeChecked();

    await page.goto('/cuenta');
    await page.getByRole('button', { name: 'Cerrar sesión' }).click();
    await expect(page).toHaveURL(/\/$/);
    expect(await page.evaluate(() => sessionStorage.length + localStorage.length)).toBe(0);
    await page.goto('/cuenta');
    await expect(page).toHaveURL(/\/entrar\?next=/);
  });
});

test('a customer downloads their data from the emailed link and deletes the account', async ({ page }) => {
  const email = await register(page, 'T157 Privacidad');
  await page.goto('/cuenta?v=privacidad');
  await page.getByRole('button', { name: 'Descargar mis datos' }).click();
  await expect(page.getByRole('status')).toContainText('Solicitud recibida');

  let link = '';
  await expect.poll(async () => (link = await exportUrlFor(email)), { timeout: 30_000 }).not.toBe('');
  const status = await page.evaluate(async (url) => (await fetch(url)).status, link);
  expect(status).toBe(200);

  const button = page.getByRole('button', { name: 'Borrar cuenta para siempre' });
  await expect(button).toBeDisabled();
  await page.getByLabel('Escribe BORRAR para confirmar').fill('BORRAR');
  await button.click();
  await expect(page.getByRole('status')).toContainText('Tu cuenta se está borrando');
  await page.goto('/entrar');
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña').fill(PASSWORD);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('alert')).toHaveText('Correo o contraseña incorrectos.');
});

test('the Galician sign-in page sends the password link without telling whether the account exists', async ({ page }) => {
  await page.goto('/gl/entrar');
  await page.getByRole('button', { name: 'Esqueciches o contrasinal?' }).click();
  await page.getByLabel('Correo electrónico').fill('nobody@example.com');
  await page.getByRole('button', { name: 'Enviarme unha ligazón' }).click();
  await expect(page.getByRole('status')).toContainText('Se hai unha conta');
});
