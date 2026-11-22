import { expect, test } from '@playwright/test';
import { clearMailbox, readSignInCode } from './helpers/mailpit.ts';

const LOGIN_PATH = '/api/v1/staff/auth/login';
const OWNER = { email: 'encargado@example.com', password: 'Str0ng!Pass#1' };

test.describe('owner signs in at https://bp.localhost', () => {
  test('with the password and sees Resumen', async ({ page }) => {
    await page.goto(LOGIN_PATH);
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'Continuar con correo' }).click();
    await page.getByLabel('Correo electrónico').fill(OWNER.email);
    await page.getByLabel('Contraseña', { exact: true }).fill(OWNER.password);
    await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByText('Resumen').first()).toBeVisible();
  });

  test('with the 6-digit code from the email and sees Resumen', async ({ page }) => {
    await clearMailbox();
    await page.goto(LOGIN_PATH);
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'Continuar con correo' }).click();
    await page.getByRole('button', { name: 'Entrar con un enlace por email' }).click();
    await page.getByLabel('Correo electrónico').fill(OWNER.email);
    await page.getByRole('button', { name: 'Enviar enlace mágico' }).click();

    const code = await readSignInCode(OWNER.email);
    for (const [index, digit] of [...code].entries()) {
      await page.getByLabel(`Dígito ${index + 1} de 6`).fill(digit);
    }

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByText('Resumen').first()).toBeVisible();
  });
});
