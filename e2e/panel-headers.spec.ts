import { expect, test } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const CSP = "default-src 'self'; script-src 'self'; connect-src 'self' wss://bp.localhost; img-src 'self' data:; frame-ancestors 'none'; form-action 'self'; base-uri 'self'";

test.describe('the login page at https://bp.localhost', () => {
  test('requests nothing outside the app origin', async ({ page, baseURL }) => {
    const origin = new URL(baseURL ?? '').origin;
    const foreign: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.protocol.startsWith('http') && url.origin !== origin) foreign.push(request.url());
    });

    await page.goto('/login');
    await page.waitForLoadState('networkidle');

    expect(foreign).toEqual([]);
  });

  test('sends the security headers', async ({ page }) => {
    const headers = (await page.goto('/login'))?.headers() ?? {};

    expect(headers['strict-transport-security']).toBe('max-age=31536000; includeSubDomains');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('no-referrer');
    expect(headers['permissions-policy']).toBe('camera=(self), microphone=(), geolocation=()');
    if (process.env.PANEL_MODE === 'static') expect(headers['content-security-policy']).toBe(CSP);
  });
});
