import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';
const PANEL = 'https://bp.localhost';
const PUBLIC = 'https://public.bp.localhost';
const PAGES = [
  '/', '/carta', '/hoy', '/visitanos',
  '/gl/', '/gl/carta', '/gl/hoy', '/gl/visitanos',
  '/en/', '/en/carta', '/en/hoy', '/en/visitanos',
  '/pt/', '/pt/carta', '/pt/hoy', '/pt/visitanos',
];

test.use({ baseURL: PUBLIC });

async function owner(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext({ baseURL: PANEL })).newPage();
  await page.goto('/login');
  const status = await page.evaluate(async (body) => {
    await fetch('/api/v1/staff/auth/csrf');
    const csrf = document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
    return (await fetch('/api/v1/staff/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }, body })).status;
  }, JSON.stringify({ email: 'encargado@example.com', password: PASSWORD }));
  expect(status).toBe(200);
  return page;
}

test('every page comes prerendered, with a CSP and no cookie', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const problems: string[] = [];
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  for (const path of PAGES) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    expect(response?.headers()['set-cookie'], path).toBeUndefined();
    expect(response?.headers()['content-security-policy'], path).toContain("script-src 'self' 'sha256-");
    await expect(page.getByRole('heading', { level: 1 }), path).toBeVisible();
    await expect(page.locator('link[rel="canonical"]'), path).toHaveAttribute('href', `${PUBLIC}${path}`);
    expect(await page.locator('script[type="application/ld+json"]').count(), path).toBe(1);
  }
  expect(await context.cookies()).toEqual([]);
  expect(problems).toEqual([]);
});

test('the Galician copy is in Galician and each page names the other languages', async ({ page }) => {
  await page.goto('/gl/carta');
  await expect(page.locator('html')).toHaveAttribute('lang', 'gl');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('A carta');
  await expect(page.locator('link[hreflang="es"]')).toHaveAttribute('href', `${PUBLIC}/carta`);
  await expect(page.locator('link[hreflang="en"]')).toHaveAttribute('href', `${PUBLIC}/en/carta`);
  await expect(page.locator('link[hreflang="pt"]')).toHaveAttribute('href', `${PUBLIC}/pt/carta`);
});

test('the cart button hydrates and the panel, console and login stay on the panel', async ({ page }) => {
  await page.goto('/carta');
  await expect(page.locator('[data-island="cart"] a')).toBeVisible();
  for (const path of ['/login', '/console']) {
    const response = await page.goto(`${PANEL}${path}`);
    expect(response?.status(), path).toBe(200);
    expect(await page.locator('script[type="application/ld+json"]').count(), path).toBe(0);
  }
});

test('a dish sold out in the panel shows Agotado on the open Carta without a reload', async ({ browser, page }) => {
  const staff = await owner(browser);
  const menu = await staff.evaluate(async () => (await (await fetch('/api/v1/menu', { cache: 'no-store' })).json()) as { categories: { items: { id: string; name: string; is_available: boolean }[] }[] });
  const dish = menu.categories.flatMap((category) => category.items).find((item) => item.is_available);
  expect(dish).toBeDefined();
  const toggle = (available: boolean) =>
    staff.evaluate(async ([id, value]) => {
      const csrf = document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      return (await fetch(`/api/v1/products/${id}/availability`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }, body: JSON.stringify({ is_available: value }) })).status;
    }, [String(dish?.id), available] as const);
  try {
    await page.goto('/carta');
    const card = page.locator(`[data-dish="${String(dish?.id)}"]`);
    await expect(card).toBeVisible();
    expect(await toggle(false)).toBe(200);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(card.locator('.tag-out')).toHaveText('Agotado', { timeout: 5000 });
    expect(await toggle(true)).toBe(200);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(card.locator('.tag-out')).toHaveCount(0, { timeout: 5000 });
  } finally {
    await toggle(true);
  }
});

async function carta(page: Page): Promise<void> {
  await page.goto('/carta');
  await expect(page.locator('[data-island="cart"] a')).toBeVisible();
}

test('the carta shows prices, allergens with names, tabs and the demo banner', async ({ page }) => {
  await carta(page);
  await expect(page.locator('.dish-price').first()).toContainText('€');
  await expect(page.locator('.cat-tabs a').first()).toBeVisible();
  await expect(page.locator('.dish-allergens').first()).toContainText(/Alérgenos/);
  await expect(page.locator('.status-banners .banner').first()).toContainText('CARTA DE PRUEBA');
  await expect(page.locator('.sheet').first()).toBeVisible();
});

test('the search finds a dish without accents and says so when there is none', async ({ page }) => {
  await carta(page);
  const name = (await page.locator('.dish-name').first().textContent()) ?? '';
  await page.getByRole('searchbox').fill(name.slice(0, 4).toUpperCase());
  await expect(page.locator('[data-dish]:not([hidden])').first()).toBeVisible();
  await page.getByRole('searchbox').fill('zzzzzzz');
  await expect(page.locator('[data-no-results]')).toHaveText('No hay platos con esa búsqueda.');
  await page.getByRole('searchbox').fill('');
  await expect(page.locator('[data-no-results]')).toHaveCount(0);
});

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

test('adding a dish fills the cart button, and a pause blocks the buttons until orders resume', async ({ browser, page }) => {
  const staff = await owner(browser);
  const before = await call(staff, 'GET', '/venue/hours');
  const week = (days: object[]) => ({ days });
  const openAllDay = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, is_open: true, opens_at: '06:00', closes_at: '05:59' }));
  expect((await call(staff, 'PUT', '/venue/hours', week(openAllDay))).status).toBe(200);
  try {
    await carta(page);
    await expect(page.locator('.status-banners .banner').filter({ hasText: 'Cerrado' })).toHaveCount(0);
    await page.locator('button[data-add]:not([disabled])').first().click();
    await expect(page.locator('[data-island="cart"] a')).toHaveAttribute('aria-label', /\(1\)/);
    expect((await call(staff, 'POST', '/venue/pause', { duration: '15m' })).status).toBe(200);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.locator('.status-banners .banner').filter({ hasText: 'Pedidos en pausa hasta' })).toBeVisible({ timeout: 8000 });
    await expect(page.locator('button[data-add]:not([disabled])')).toHaveCount(0);
    expect((await call(staff, 'DELETE', '/venue/pause')).status).toBe(200);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.locator('button[data-add]:not([disabled])').first()).toBeVisible({ timeout: 8000 });
  } finally {
    await call(staff, 'DELETE', '/venue/pause');
    const original = (before.body['weekly'] as Record<string, unknown>[]).map(({ past_midnight: _past, ...day }) => day);
    const restored = await call(staff, 'PUT', '/venue/hours', week(original));
    expect(restored.status).toBe(200);
  }
});
