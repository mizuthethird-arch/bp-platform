import { expect, test, type Browser, type Page } from '@playwright/test';
import { ensureOpenShift } from './helpers/shift.ts';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';
const OWNER_PIN = '4321';
const openAllDay = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, is_open: true, opens_at: '06:00', closes_at: '05:59' }));

async function call(page: Page, method: string, path: string, body?: object, extra: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  return page.evaluate(
    async ([verb, url, json, headers]) => {
      const csrf = () => document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      if (csrf() === '') await fetch('/api/v1/staff/auth/csrf');
      const response = await fetch(`/api/v1${url}`, {
        method: verb,
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf(), ...headers },
        body: json || null,
      });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    [method, path, body ? JSON.stringify(body) : '', extra] as const,
  );
}

/** The header that proves the owner just typed the PIN, which the venue settings ask for. */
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

async function setOnlinePayment(staff: Page, on: boolean): Promise<void> {
  const saved = await call(staff, 'PATCH', '/venue/settings', { online_payment_enabled: on }, await pinConfirmation(staff));
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
}

/** Opens the bar all day and turns online payment on while the test runs, then puts both back. */
async function withOnlinePayment(browser: Browser, run: (staff: Page) => Promise<void>): Promise<void> {
  const staff = await (await browser.newContext()).newPage();
  await staff.goto('/login');
  expect((await call(staff, 'POST', '/staff/auth/login', { email: 'encargado@example.com', password: PASSWORD })).status).toBe(200);
  await ensureOpenShift(staff);
  expect((await call(staff, 'DELETE', '/venue/pause')).status).toBe(200);
  const before = await call(staff, 'GET', '/venue/hours');
  expect((await call(staff, 'PUT', '/venue/hours', { days: openAllDay })).status).toBe(200);
  await setOnlinePayment(staff, true);
  try {
    await run(staff);
  } finally {
    await setOnlinePayment(staff, false);
    const original = (before.body['weekly'] as Record<string, unknown>[]).map(({ past_midnight: _past, ...day }) => day);
    expect((await call(staff, 'PUT', '/venue/hours', { days: original })).status).toBe(200);
  }
}

/** Puts one dish in the cart from the carta and opens the checkout with the name filled in. */
async function checkout(page: Page): Promise<void> {
  await page.goto('/carta');
  const add = page.locator('button[data-add]:not([disabled])').first();
  await expect(add).toBeVisible({ timeout: 8000 });
  await add.click();
  await page.locator('[data-island="cart"] a').click();
  await expect(page.locator('.sum.tot')).toContainText('€');
  await page.getByLabel('Nombre').fill('Pago ahora');
}

test('a customer pays now through 3-D Secure on payments-sim, comes back to the tracking page and sees Pagado', async ({ browser, page }) => {
  await withOnlinePayment(browser, async () => {
    await checkout(page);
    await page.getByRole('button', { name: /Pagar ahora con tarjeta, Bizum o wallet/ }).click();
    await page.getByRole('button', { name: 'Hacer el pedido' }).click();

    await expect(page).toHaveURL(/^https:\/\/pay\.bp\.localhost\/s\/cs_/, { timeout: 20_000 });
    await page.getByRole('button', { name: '3-D Secure' }).click();
    await expect(page.getByRole('heading', { name: 'Verificación 3-D Secure' })).toBeVisible();
    await page.getByRole('button', { name: 'Autenticar' }).click();
    await expect(page.getByRole('heading', { name: 'Estado: paid' })).toBeVisible();
    await page.getByRole('link', { name: 'Volver' }).click();

    await expect(page).toHaveURL(/\/pedido\?id=/);
    await expect(page.locator('.bignum')).toHaveText(/^\d+$/);
    await expect(page.getByText('Pagado online')).toBeVisible({ timeout: 15_000 });
    await page.goto('/pedir');
    await expect(page.getByText('Tu pedido está vacío.')).toBeVisible();
  });
});

test('a declined payment says nothing was charged and the cart is still there to pay at pickup', async ({ browser, page }) => {
  await withOnlinePayment(browser, async () => {
    await checkout(page);
    await page.getByRole('button', { name: /Pagar ahora/ }).click();
    await page.getByRole('button', { name: 'Hacer el pedido' }).click();
    await expect(page).toHaveURL(/^https:\/\/pay\.bp\.localhost\/s\/cs_/, { timeout: 20_000 });
    await page.getByRole('button', { name: 'Rechazar' }).click();
    await page.getByRole('link', { name: 'Volver' }).click();

    await expect(page.getByRole('alert').filter({ hasText: 'El pago no se completó' })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('link', { name: 'Volver a pedir y pagar al recoger' }).click();
    await expect(page.getByRole('button', { name: /Pago al recoger/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.sum.tot')).toContainText('€');
  });
});

test('pay at pickup still works while online payment is on', async ({ browser, page }) => {
  await withOnlinePayment(browser, async () => {
    await checkout(page);
    await page.getByRole('button', { name: 'Hacer el pedido' }).click();
    await expect(page).toHaveURL(/\/pedido\?id=/);
    await expect(page.locator('.bignum')).toHaveText(/^\d+$/);
    await expect(page.getByText('Pagado online')).toHaveCount(0);
  });
});
