import { expect, test, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const SIGN_IN_TIMEOUT = 15_000;

async function signInWithGoogle(page: Page, email: string) {
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Continuar con Google' }).click();
  await expect(page).toHaveURL(/^https:\/\/oauth\.bp\.localhost\/google\/authorize/);
  await page.locator('input[name="username"]').fill(email);
  await page.locator('textarea[name="claims"]').fill(JSON.stringify({ email, email_verified: true }));
  await page.locator('input[type="submit"], button[type="submit"]').first().click();
}

test.describe('Google sign-in through the mock at https://oauth.bp.localhost', () => {
  test('the owner enters the panel with Google', async ({ page }) => {
    await signInWithGoogle(page, 'encargado@example.com');

    await expect(page).toHaveURL(/\/dashboard$/, { timeout: SIGN_IN_TIMEOUT });
    await expect(page.getByText('Resumen').first()).toBeVisible();
  });

  test('a Google account with no staff member gets no panel access', async ({ page }) => {
    await signInWithGoogle(page, 'nadie@example.com');

    await expect(page.getByRole('button', { name: 'Probar con otra cuenta de Google' })).toBeVisible({ timeout: SIGN_IN_TIMEOUT });
    await expect(page).not.toHaveURL(/\/dashboard$/);
  });
});
