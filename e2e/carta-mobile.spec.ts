import { expect, test, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';
const PHONE = { width: 390, height: 844 };

/** Signs in through the API, then opens the carta on a phone-sized screen. */
async function openCartaOnPhone(page: Page): Promise<void> {
  await page.setViewportSize(PHONE);
  await page.goto('/api/v1/menu');
  const status = await page.evaluate(
    async ([body]) => {
      await fetch('/api/v1/staff/auth/csrf');
      const csrf = document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      const headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf };
      return (await fetch('/api/v1/staff/auth/login', { method: 'POST', headers, body })).status;
    },
    [JSON.stringify({ email: 'encargado@example.com', password: PASSWORD })],
  );
  expect(status).toBe(200);
  await page.goto('/dashboard/carta');
  await expect(page.getByRole('heading', { level: 1, name: 'Carta' })).toBeVisible();
}

test('the carta fits a phone screen without horizontal scrolling', async ({ page }) => {
  await openCartaOnPhone(page);
  const widths = await page.evaluate(() => {
    const main = document.querySelector('main');
    return {
      page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      main: main ? main.scrollWidth - main.clientWidth : 0,
    };
  });
  expect(widths).toEqual({ page: 0, main: 0 });
});
