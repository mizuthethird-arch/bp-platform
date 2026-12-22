import { expect, test, type Page } from '@playwright/test';
import { clearMailbox, readSignInCode } from './helpers/mailpit.ts';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const OWNER = { email: 'encargado@example.com', password: 'Str0ng!Pass#1' };
/** The panel shows its sign-in animation (about 4 s) before it opens the dashboard. */
const SIGN_IN_TIMEOUT = 15_000;

async function openLogin(page: Page) {
  await page.goto('/login');
  await expect(page.getByRole('heading', { level: 1, name: 'Acceso del equipo' })).toBeVisible();
  await page.waitForLoadState('networkidle');
}

async function postFromPage(page: Page, path: string, body: object): Promise<number> {
  return page.evaluate(
    async ([url, json]) => {
      await fetch('/api/v1/staff/auth/csrf');
      const csrf = document.cookie.split('; ').find((pair) => pair.startsWith('__Host-bp_csrf='))?.split('=')[1] ?? '';
      const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }, body: json });
      return response.status;
    },
    [path, JSON.stringify(body)],
  );
}

test.describe('owner signs in at https://bp.localhost', () => {
  test('with the password and sees Resumen', async ({ page }) => {
    await openLogin(page);
    await page.getByRole('button', { name: 'Continuar con correo' }).click();
    await page.getByLabel('Correo electrónico').fill(OWNER.email);
    await page.getByLabel('Contraseña', { exact: true }).fill(OWNER.password);
    await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();

    await expect(page).toHaveURL(/\/dashboard$/, { timeout: SIGN_IN_TIMEOUT });
    await expect(page.getByText('Resumen').first()).toBeVisible();
  });

  test('with the 6-digit code from the email and sees Resumen', async ({ page }) => {
    await clearMailbox();
    await openLogin(page);

    const requested = await postFromPage(page, '/api/v1/staff/auth/magic-link', { email: OWNER.email });
    expect(requested).toBe(202);
    const code = await readSignInCode(OWNER.email);
    expect(code).toMatch(/^\d{6}$/);
    const verified = await postFromPage(page, '/api/v1/staff/auth/magic-link/verify', { email: OWNER.email, code });
    expect(verified).toBe(200);

    await page.goto('/dashboard');
    await expect(page.getByText('Resumen').first()).toBeVisible();
  });
});
