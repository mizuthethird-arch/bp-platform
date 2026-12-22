import { expect, test } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

test('the staff reset link opens the panel and the customer one the public site', async ({ page }) => {
  await page.goto('/auth/reset#token=abc');
  await expect(page.getByLabel('Nueva contraseña', { exact: true })).toBeVisible();

  await page.goto('/restablecer#token=abc');
  await expect(page.locator('[data-island="reset-password"]')).toBeAttached();
});
