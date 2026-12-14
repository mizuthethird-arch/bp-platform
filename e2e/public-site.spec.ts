import { expect, test, type Browser, type Page } from '@playwright/test';

const PASSWORD = 'Str0ng!Pass#1';
const PAGES = ['/', '/carta', '/hoy', '/visitanos', '/gl/', '/gl/carta', '/gl/hoy', '/gl/visitanos'];

async function owner(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/login');
  const status = await page.evaluate(async (body) => {
    await fetch('/api/v1/staff/auth/csrf');
    const csrf = document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
    return (await fetch('/api/v1/staff/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }, body })).status;
  }, JSON.stringify({ email: 'encargado@example.com', password: PASSWORD }));
  expect(status).toBe(200);
  return page;
}

test('the eight pages come prerendered, with a CSP and no cookie', async ({ browser }) => {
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
    await expect(page.locator('link[rel="canonical"]'), path).toHaveAttribute('href', `https://bp.localhost${path}`);
    expect(await page.locator('script[type="application/ld+json"]').count(), path).toBe(1);
  }
  expect(await context.cookies()).toEqual([]);
  expect(problems).toEqual([]);
});

test('the Galician copy is in Galician and each page names the other language', async ({ page }) => {
  await page.goto('/gl/carta');
  await expect(page.locator('html')).toHaveAttribute('lang', 'gl');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('A carta');
  await expect(page.locator('link[hreflang="es"]')).toHaveAttribute('href', 'https://bp.localhost/carta');
});

test('the cart button hydrates and the panel, console and login stay on the panel', async ({ page }) => {
  await page.goto('/carta');
  await expect(page.locator('[data-island="cart"] a')).toBeVisible();
  for (const path of ['/login', '/console']) {
    const response = await page.goto(path);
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
