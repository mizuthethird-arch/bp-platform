import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';
/** The panel shows its sign-in animation (about 4 s) before it opens the dashboard. */
const SIGN_IN_TIMEOUT = 15_000;
const DISH = 'Disponible: Pulpo á feira';

/** A new browser signed in through the API, on Resumen with its live feed connected. */
async function onResumen(browser: Browser, email: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/api/v1/menu');
  const status = await page.evaluate(
    async ([body]) => {
      await fetch('/api/v1/staff/auth/csrf');
      const csrf = document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      const headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf };
      return (await fetch('/api/v1/staff/auth/login', { method: 'POST', headers, body })).status;
    },
    [JSON.stringify({ email, password: PASSWORD })],
  );
  expect(status).toBe(200);
  const feed = page.waitForEvent('websocket', { timeout: SIGN_IN_TIMEOUT });
  await page.goto('/dashboard');
  await feed;
  return page;
}

test('the kitchen marks a dish sold out and the owner sees it without a reload', async ({ browser }) => {
  const owner = await onResumen(browser, 'encargado@example.com');
  const cook = await onResumen(browser, 'cocina@example.com');
  const ownerBox = owner.getByRole('checkbox', { name: DISH });
  const cookBox = cook.getByRole('checkbox', { name: DISH });
  await expect(owner.getByText('Moluscos').first()).toBeVisible();
  await expect(cookBox).toBeVisible();
  if (!(await cookBox.isChecked())) await cookBox.click();
  await expect(ownerBox).toBeChecked();

  await cookBox.click();
  await expect(ownerBox).not.toBeChecked({ timeout: 3000 });
  await owner.reload();
  await expect(ownerBox).not.toBeChecked();
  await cookBox.click();
  await expect(ownerBox).toBeChecked({ timeout: 3000 });
});

test('nobody without a session reads or changes the dishes', async ({ page }) => {
  await page.goto('/api/v1/menu');
  const statuses = await page.evaluate(async () => [
    (await fetch('/api/v1/admin/products', { credentials: 'omit' })).status,
    (await fetch('/api/v1/products/x/availability', { method: 'PATCH', credentials: 'omit' })).status,
  ]);
  expect(statuses).toEqual([401, 403]);
});
