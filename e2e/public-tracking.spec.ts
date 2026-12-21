import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import './helpers/close-contexts.ts';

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

async function owner(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/login');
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

async function placeFromCarta(page: Page, name: string, path = '/carta'): Promise<string> {
  await page.goto(path);
  const add = page.locator('button[data-add]:not([disabled])').first();
  await expect(add).toBeVisible({ timeout: 8000 });
  await add.click();
  await page.locator('[data-island="cart"] a').click();
  await expect(page.locator('.sum.tot')).toContainText('€');
  await page.getByLabel(/^(Nombre|Nome)$/).fill(name);
  await page.getByRole('button', { name: /^(Hacer el pedido|Facer o pedido)$/ }).click();
  await expect(page).toHaveURL(/\/pedido\?id=/);
  return new URL(page.url()).searchParams.get('id') ?? '';
}

test('a guest lands on the tracking page and follows the order live until it is ready', async ({ browser, page }) => {
  await withOpenBar(browser, async (staff) => {
    const id = await placeFromCarta(page, 'T156 Ana');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
    await expect(page.locator('.bignum')).toHaveText(/^\d+$/);
    await expect(page.locator('.ticket .tag')).toHaveText('Recibido');
    await expect(page.getByText('En directo')).toBeVisible({ timeout: 8000 });

    expect((await call(staff, 'POST', `/orders/${id}/status`, { to: 'preparing' })).status).toBe(200);
    await expect(page.locator('.ticket .tag')).toHaveText('Preparando', { timeout: 5000 });
    expect((await call(staff, 'POST', `/orders/${id}/status`, { to: 'ready' })).status).toBe(200);
    await expect(page.getByRole('heading', { name: '¡Pedido listo!' })).toBeVisible({ timeout: 5000 });

    await page.goto('/carta');
    await page.locator('[data-island="order-status"] a').click();
    await expect(page).toHaveURL(new RegExp(`/pedido\\?id=${id}#[0-9a-f]{32}$`));
    await expect(page.getByRole('heading', { name: '¡Pedido listo!' })).toBeVisible();
  });
});

test('a Galician order lands on the Galician tracking page', async ({ browser, page }) => {
  await withOpenBar(browser, async () => {
    await placeFromCarta(page, 'T156 Uxía', '/gl/carta');
    await expect(page).toHaveURL(/\/gl\/pedido\?id=/);
    await expect(page.getByText('O teu número', { exact: true })).toBeVisible();
  });
});

test('a signed-in customer opens the order without the private link, and another visitor cannot', async ({ browser, page }) => {
  await withOpenBar(browser, async () => {
    await page.goto('/carta');
    const email = `cliente-${randomUUID().slice(0, 8)}@example.com`;
    const created = await call(page, 'POST', '/auth/register', { email, password: PASSWORD, display_name: 'Cliente T156', consents: { terms: true } });
    expect(created.status).toBe(201);
    const id = await placeFromCarta(page, 'Cliente T156');

    await page.context().clearCookies({ name: 'bp_track' });
    await page.goto(`/pedido?id=${id}`);
    await expect(page.locator('.bignum')).toHaveText(/^\d+$/);
    await expect(page.getByText('En directo')).toBeVisible({ timeout: 8000 });

    const stranger = await (await browser.newContext()).newPage();
    await stranger.goto(`/pedido?id=${id}`);
    await expect(stranger.getByRole('heading', { name: 'No encontramos ese pedido' })).toBeVisible();
    await stranger.goto(`/pedido?id=${id}#${'0'.repeat(32)}`);
    await expect(stranger.getByRole('heading', { name: 'No encontramos ese pedido' })).toBeVisible();
  });
});
