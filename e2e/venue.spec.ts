import { expect, test } from '@playwright/test';

const OWNER = { email: 'encargado@example.com', password: 'Str0ng!Pass#1' };
/** The panel shows its sign-in animation (about 4 s) before it opens the dashboard. */
const SIGN_IN_TIMEOUT = 15_000;

test('the owner pauses and resumes orders on Resumen, served by bp-venue', async ({ page }) => {
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Continuar con correo' }).click();
  await page.getByLabel('Correo electrónico').fill(OWNER.email);
  await page.getByLabel('Contraseña', { exact: true }).fill(OWNER.password);
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: SIGN_IN_TIMEOUT });

  const open = page.getByText('PEDIDOS ABIERTOS').first();
  const paused = page.getByText(/PEDIDOS PAUSADOS/).first();
  const resume = page.getByRole('button', { name: 'Reanudar pedidos' }).first();
  await expect(open.or(paused)).toBeVisible();
  if (await paused.isVisible()) await resume.click();
  await expect(open).toBeVisible();

  await page.getByRole('button', { name: 'Pausar pedidos' }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: '15 min' }).click();
  await expect(paused).toBeVisible();

  await page.reload();
  await expect(paused).toBeVisible();

  await resume.click();
  await expect(open).toBeVisible();
});
