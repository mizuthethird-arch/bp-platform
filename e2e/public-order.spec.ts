import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';

async function call(page: Page, method: string, path: string, body?: object): Promise<{ status: number; body: any }> {
  return page.evaluate(
    async ([verb, url, json]) => {
      const csrf = document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      const response = await fetch(`/api/v1${url}`, { method: verb, cache: 'no-store', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }, body: json || null });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    [method, path, body ? JSON.stringify(body) : ''] as const,
  );
}

async function owner(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/login');
  await page.evaluate(() => fetch('/api/v1/staff/auth/csrf'));
  expect((await call(page, 'POST', '/staff/auth/login', { email: 'encargado@example.com', password: PASSWORD })).status).toBe(200);
  return page;
}

const openAllDay = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, is_open: true, opens_at: '06:00', closes_at: '05:59' }));

async function withOpenBar(browser: Browser, run: (staff: Page) => Promise<void>): Promise<void> {
  const staff = await owner(browser);
  const before = await call(staff, 'GET', '/venue/hours');
  expect((await call(staff, 'PUT', '/venue/hours', { days: openAllDay })).status).toBe(200);
  try {
    await run(staff);
  } finally {
    const original = (before.body['weekly'] as Record<string, unknown>[]).map(({ past_midnight: _past, ...day }) => day);
    expect((await call(staff, 'PUT', '/venue/hours', { days: original })).status).toBe(200);
  }
}

async function fillCart(page: Page, path = '/carta'): Promise<void> {
  await page.goto(path);
  const add = page.locator('button[data-add]:not([disabled])').first();
  await expect(add).toBeVisible({ timeout: 8000 });
  await add.click();
  await add.click();
  await expect(page.locator('[data-island="cart"] a')).toHaveAttribute('aria-label', /\(2\)/);
}

test('a guest orders from the carta, pays at pickup and the order reaches the staff list', async ({ browser, page }) => {
  await withOpenBar(browser, async (staff) => {
    await fillCart(page);
    await page.locator('[data-island="cart"] a').click();
    await expect(page).toHaveURL(/\/pedir$/);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
    await expect(page.getByRole('heading', { name: 'Tu pedido', level: 1 })).toBeVisible();
    await expect(page.getByText('Pago al recoger')).toBeVisible();
    await expect(page.getByRole('button', { name: /Lo antes posible/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.sum.tot')).toContainText('€');
    await page.getByLabel('Nombre').fill('T155 Ana');
    await page.getByRole('button', { name: 'Hacer el pedido' }).click();
    await expect(page).toHaveURL(/\/pedido\?id=[^#]+#[0-9a-f]{32}$/);
    await expect(page.locator('.bignum')).toHaveText(/^\d+$/);
    const number = (await page.locator('.bignum').textContent())?.trim() ?? '';
    expect(number).toMatch(/^\d+$/);
    expect(await page.evaluate(() => sessionStorage.getItem('bp-cart'))).toBeNull();
    const saved = JSON.parse((await page.evaluate(() => localStorage.getItem('bp-last-order'))) ?? '{}') as { id: string };
    await expect
      .poll(async () => (await call(staff, 'GET', `/orders/${saved.id}`)).body['status'], { timeout: 5000 })
      .toBe('new');
    const order = (await call(staff, 'GET', `/orders/${saved.id}`)).body;
    expect(order).toMatchObject({ number, channel: 'app', customer_name: 'T155 Ana' });
  });
});

test('the Galician checkout shows an empty cart with a way back to the carta', async ({ page }) => {
  await page.goto('/gl/pedir');
  await expect(page.getByText('O teu pedido está baleiro.')).toBeVisible();
  await page.getByRole('link', { name: 'Ver a carta' }).click();
  await expect(page).toHaveURL(/\/gl\/carta$/);
});

test('a pause for the rest of the day stops the checkout from placing the order', async ({ browser, page }) => {
  await withOpenBar(browser, async (staff) => {
    await fillCart(page);
    await page.goto('/pedir');
    await expect(page.locator('.sum.tot')).toContainText('€');
    await page.getByLabel('Nombre').fill('T155 pausa');
    expect((await call(staff, 'POST', '/venue/pause', { duration: 'rest_of_day', reason: 'e2e T155' })).status).toBe(200);
    try {
      await expect.poll(async () => (await call(staff, 'GET', '/pickup-slots')).body['asap'], { timeout: 3000 }).toBeNull();
      await page.getByRole('button', { name: 'Hacer el pedido' }).click();
      await expect(page.getByRole('alert')).toContainText('no aceptamos pedidos', { timeout: 8000 });
    } finally {
      await call(staff, 'DELETE', '/venue/pause');
    }
  });
});
