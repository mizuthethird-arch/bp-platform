import { expect, test, type Page } from '@playwright/test';
import { storedNames, undocumented } from './helpers/browser-storage.ts';
import { closeContexts } from './helpers/close-contexts.ts';
import { keepBarOpen } from './helpers/open-all-day.ts';
import { signInSharedCustomer } from './helpers/shared-customer.ts';

test.afterEach(closeContexts);
keepBarOpen();

const PUBLIC = 'https://public.bp.localhost';
/** The panel shows its sign-in animation (about 4 s) before it opens the dashboard. */
const SIGN_IN_TIMEOUT = 15_000;

function call(page: Page, method: string, path: string, body?: object): Promise<{ status: number; body: unknown }> {
  return page.evaluate(
    async ([verb, url, json]) => {
      const csrf = () => document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      if (csrf() === '') await fetch('/api/v1/staff/auth/csrf');
      const response = await fetch(`/api/v1${url}`, { method: verb, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf() }, body: json || null });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    [method, path, body ? JSON.stringify(body) : ''] as const,
  );
}

/** Checks that the browser keeps the names given, and nothing that docs/legal/cookies.md does not list. */
async function expectStored(page: Page, expected: string[]): Promise<void> {
  await expect.poll(() => storedNames(page)).toEqual(expect.arrayContaining(expected));
  expect(undocumented(await storedNames(page))).toEqual([]);
}

test.describe('the public site', () => {
  test('keeps nothing for somebody who only reads', async ({ page }) => {
    for (const path of ['/', '/carta', '/agenda', '/visitanos', '/cookies']) await page.goto(`${PUBLIC}${path}`);
    expect(await storedNames(page)).toEqual([]);
  });

  test('keeps only documented names for a guest who orders', async ({ page }) => {
    await page.goto(`${PUBLIC}/carta`);
    await page.locator('.allergen-filter .btn').first().click();
    await page.getByRole('dialog').locator('.chip').filter({ hasText: 'Moluscos' }).click();
    await page.keyboard.press('Escape');
    await page.locator('.carta-list [data-dish]:not([hidden]) button[data-add]:not([disabled])').first().click();
    await expectStored(page, ['bp-allergens', 'bp-cart']);

    await page.locator('[data-island="cart"] a').click();
    await page.getByLabel('Nombre').fill('T276 Antía');
    await page.getByRole('button', { name: 'Hacer el pedido' }).click();
    await expect(page).toHaveURL(/\/pedido\?id=/);
    await expectStored(page, ['bp-last-order']);
    expect(await storedNames(page)).not.toContain('bp-cart');
  });

  test('keeps only documented names for a customer', async ({ page }) => {
    await page.goto(`${PUBLIC}/entrar`);
    await signInSharedCustomer((method, path, body) => call(page, method, path, body));
    await page.goto(`${PUBLIC}/cuenta`);
    await expect(page.getByRole('heading', { name: 'Cuenta' })).toBeVisible();
    await expectStored(page, ['__Host-bp_c_at', '__Host-bp_csrf', 'bp_c_rt']);
  });
});

test('the panel keeps only documented names on a remembered device', async ({ page }) => {
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Continuar con correo' }).click();
  await page.getByLabel('Correo electrónico').fill('encargado@example.com');
  await page.getByLabel('Contraseña', { exact: true }).fill('Str0ng!Pass#1');
  await page.getByLabel('Recordar este dispositivo').setChecked(true);
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: SIGN_IN_TIMEOUT });
  await page.getByRole('button', { name: /Activar modo/ }).first().click();
  await expectStored(page, ['__Host-bp_csrf', '__Host-bp_s_at', 'bp_s_rt', 'praza-remember-device', 'praza-theme']);

  for (const path of ['/console', '/cocina']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    await expectStored(page, []);
  }
});
