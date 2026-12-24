import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';
import { openConsole } from './helpers/console.ts';
import { cutNetwork } from './helpers/docker.ts';
import { keepBarOpen } from './helpers/open-all-day.ts';
import { ensureOpenShift } from './helpers/shift.ts';

test.describe.configure({ mode: 'serial' });
test.afterEach(closeContexts);
keepBarOpen();

const PASSWORD = 'Str0ng!Pass#1';
const DAY_MS = 24 * 60 * 60 * 1000;

function call(page: Page, method: string, path: string, body?: object): Promise<{ status: number; body: any }> {
  return page.evaluate(
    async ([verb, url, json]) => {
      const csrf = () => document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      if (csrf() === '') await fetch('/api/v1/staff/auth/csrf');
      const response = await fetch(`/api/v1${url}`, {
        method: verb,
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf(), 'Idempotency-Key': crypto.randomUUID() },
        body: json || null,
      });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    [method, path, body ? JSON.stringify(body) : ''] as const,
  );
}

async function owner(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/api/v1/menu');
  expect((await call(page, 'POST', '/staff/auth/login', { email: 'encargado@example.com', password: PASSWORD })).status).toBe(200);
  return page;
}

/** A guest orders one dish on the web, to pay at the bar. */
async function placeOrder(page: Page, staff: Page): Promise<{ id: string; number: string; total_cents: number }> {
  await page.goto('/carta');
  const add = page.locator('button[data-add]:not([disabled])').first();
  await expect(add).toBeVisible({ timeout: 8000 });
  await add.click();
  await page.locator('[data-island="cart"] a').click();
  await expect(page.locator('.sum.tot')).toContainText('€');
  await page.getByLabel('Nombre').fill('Sin red');
  await page.getByRole('button', { name: 'Hacer el pedido' }).click();
  await expect(page).toHaveURL(/\/pedido\?id=/, { timeout: 20_000 });
  const id = new URL(page.url()).searchParams.get('id') ?? '';
  return (await call(staff, 'GET', `/orders/${id}`)).body;
}

const statusOf = async (staff: Page, id: string) => (await call(staff, 'GET', `/orders/${id}`)).body.status as string;

test('the console keeps the taps while the network is cut, and sends them in order when it is back', async ({ browser, page }) => {
  const staff = await owner(browser);
  const order = await placeOrder(page, staff);
  await openConsole(staff);
  const start = staff.getByRole('button', { name: `Empezar a preparar #${order.number}`, exact: true });
  await expect(start).toBeVisible();

  const restore = await cutNetwork();
  try {
    await start.click();
    await staff.getByRole('button', { name: `Marcar listo #${order.number}`, exact: true }).click();
    await expect(staff.getByText('Pendiente de enviar · 2')).toBeVisible({ timeout: 15_000 });
    await expect(staff.getByRole('region', { name: 'Listos' }).getByText(`#${order.number}`, { exact: true })).toBeVisible();
  } finally {
    await restore();
  }
  await expect(staff.getByText('2 cambios enviados · 0 conflictos')).toBeVisible({ timeout: 40_000 });
  expect(await statusOf(staff, order.id)).toBe('ready');
});

test('a tap that comes too late is shown as a conflict and changes nothing', async ({ browser, page }) => {
  const staff = await owner(browser);
  const other = await owner(browser);
  const order = await placeOrder(page, staff);
  await openConsole(staff);
  const start = staff.getByRole('button', { name: `Empezar a preparar #${order.number}`, exact: true });
  await expect(start).toBeVisible();

  await staff.context().setOffline(true);
  await expect(staff.getByText(/Sin conexión desde las/)).toBeVisible();
  await start.click();
  await expect(staff.getByText('Pendiente de enviar · 1')).toBeVisible();
  for (const to of ['preparing', 'ready']) {
    expect((await call(other, 'POST', `/orders/${order.id}/status`, { to })).status).toBe(200);
  }
  await staff.context().setOffline(false);
  await expect(staff.getByText(`#${order.number} ya estaba en Listo en otro dispositivo: se mantiene Listo.`)).toBeVisible({ timeout: 40_000 });
  expect(await statusOf(other, order.id)).toBe('ready');
});

test('a gift card sold at the bar pays a bill of the console', async ({ browser, page }) => {
  const staff = await owner(browser);
  await ensureOpenShift(staff);
  await staff.goto('/crecimiento/tarjetas-regalo');
  await staff.getByRole('button', { name: 'Emitir tarjeta' }).click();
  await staff.getByRole('button', { name: /^50,00/ }).click();
  await staff.getByRole('button', { name: 'Emitir', exact: true }).click();
  const shown = staff.getByText(/^BPRZ(-[0-9A-Z]{4}){4}$/);
  await expect(shown).toBeVisible();
  const code = await shown.innerText();

  const order = await placeOrder(page, staff);
  await openConsole(staff);
  await staff.getByRole('button', { name: `Cobrar #${order.number}`, exact: true }).click();
  await staff.getByRole('button', { name: 'Tarjeta regalo' }).click();
  await staff.getByLabel('Código de la tarjeta').fill(code);
  await staff.getByRole('button', { name: 'Usar tarjeta' }).click();
  await expect(staff.getByText('Cuenta cobrada.')).toBeVisible();
  const left = await call(page, 'POST', '/gift-cards/balance', { code });
  expect(left.body.balance_cents).toBe(5000 - order.total_cents);
});

test('a reservation taken by phone is seated from the list', async ({ browser }) => {
  const staff = await owner(browser);
  const day = new Date(Date.now() + 4 * DAY_MS).toISOString().slice(0, 10);
  const name = `Teléfono ${Date.now()}`;
  await staff.goto('/reservas');
  await staff.getByRole('button', { name: 'Nueva reserva' }).click();
  const form = staff.getByRole('dialog');
  await form.getByLabel('Nombre').fill(name);
  await form.getByLabel('Día').fill(day);
  await form.getByLabel('Hora').fill('21:00');
  await form.getByRole('button', { name: 'Guardar reserva' }).click();
  await staff.getByRole('button', { name: `Sentar a ${name}` }).click();
  await expect(staff.getByRole('row').filter({ hasText: name }).getByText('Sentados')).toBeVisible();
});
