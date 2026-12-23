import { expect, test } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PANEL = 'https://bp.localhost';
const PUBLIC = 'https://public.bp.localhost';
const ROUTES = [
  '/', '/carta', '/hoy', '/visitanos', '/agenda', '/historia', '/entrar', '/cuenta', '/restablecer', '/privacidad', '/aviso-legal', '/cookies',
  '/gl/', '/gl/carta', '/gl/hoy', '/gl/visitanos', '/gl/agenda', '/gl/historia',
  '/en/', '/en/carta', '/en/hoy', '/en/visitanos', '/en/agenda', '/en/historia',
  '/pt/', '/pt/carta', '/pt/hoy', '/pt/visitanos', '/pt/agenda', '/pt/historia',
];
const REDIRECTED = ROUTES.filter((route) => route !== '/');

test.describe('the public host', () => {
  for (const route of ROUTES) {
    test(`${route} shows the public site and not the dashboard`, async ({ page }) => {
      const response = await page.goto(`${PUBLIC}${route}`);
      expect(response?.status()).toBe(200);
      expect(page.url()).toBe(`${PUBLIC}${route}`);
      await expect(page.locator('script[src*="/src/main.tsx"]')).toHaveCount(0);
      await expect(page.locator('main.pbody')).toBeVisible();
    });
  }

  test('does not serve the panel pages', async ({ page }) => {
    for (const route of ['/login', '/console', '/dashboard']) {
      const response = await page.goto(`${PUBLIC}${route}`);
      expect(response?.status(), route).toBe(404);
    }
  });

  test('reaches the menu API and the staff stream asks for a staff login', async ({ page }) => {
    await page.goto(`${PUBLIC}/carta`);
    const status = await page.evaluate(async () => ({
      menu: (await fetch('/api/v1/menu')).status,
      stream: (await fetch('/api/v1/console/stream')).status,
    }));
    expect(status.menu).toBe(200);
    expect(status.stream).toBe(401);
  });

  test('passes the CSRF origin check, so customer forms can post from it', async ({ page }) => {
    await page.goto(`${PUBLIC}/carta`);
    const status = await page.evaluate(async () => {
      await fetch('/api/v1/staff/auth/csrf');
      const csrf = document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      const response = await fetch('/api/v1/staff/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }, body: JSON.stringify({ email: 'nobody@example.com', password: 'wrong' }) });
      return response.status;
    });
    expect([400, 401, 422, 429]).toContain(status);
  });
});

test.describe('the panel host', () => {
  test('keeps the dashboard on / and the login on /login', async ({ page }) => {
    for (const route of ['/', '/login']) {
      const response = await page.goto(`${PANEL}${route}`);
      expect(response?.status(), route).toBe(200);
      expect(new URL(page.url()).host, route).toBe('bp.localhost');
      await expect(page.locator('script[src*="/src/main.tsx"], script[src*="/assets/"]').first()).toBeAttached();
    }
  });

  for (const route of REDIRECTED) {
    test(`sends ${route} to the public host`, async ({ page }) => {
      await page.goto(`${PANEL}${route}`);
      expect(page.url()).toBe(`${PUBLIC}${route}`);
      await expect(page.locator('main.pbody')).toBeVisible();
    });
  }
});
