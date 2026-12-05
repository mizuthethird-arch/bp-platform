import { expect, test } from '@playwright/test';

const OWNER = { email: 'encargado@example.com', password: 'Str0ng!Pass#1' };
/** The panel shows its sign-in animation (about 4 s) before it opens the dashboard. */
const SIGN_IN_TIMEOUT = 15_000;

test('Resumen shows the hours and preparation time served by bp-venue', async ({ page }) => {
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Continuar con correo' }).click();
  await page.getByLabel('Correo electrónico').fill(OWNER.email);
  await page.getByLabel('Contraseña', { exact: true }).fill(OWNER.password);
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: SIGN_IN_TIMEOUT });

  await expect(page.getByText('Lun–Jue').first()).toBeVisible();
  await expect(page.getByText('12:00–02:00').first()).toBeVisible();
  await expect(page.getByText(/^\d+ minutos$/).first()).toBeVisible();
});
