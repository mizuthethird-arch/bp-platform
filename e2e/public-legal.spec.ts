import { expect, test } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PAGES = [
  ['/privacidad', 'Política de privacidad'],
  ['/aviso-legal', 'Aviso legal'],
  ['/cookies', 'Cookies'],
  ['/gl/privacidad', 'Política de privacidade'],
  ['/gl/aviso-legal', 'Aviso legal'],
  ['/gl/cookies', 'Cookies'],
] as const;

test('the legal pages come prerendered in both languages, with a CSP and no cookie', async ({ page }) => {
  for (const [path, heading] of PAGES) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    expect(response?.headers()['set-cookie'], path).toBeUndefined();
    expect(response?.headers()['content-security-policy'], path).toContain("frame-ancestors 'none'");
    await expect(page.getByRole('heading', { level: 1 }), path).toHaveText(heading);
  }
  await page.goto('/privacidad');
  await expect(page.getByText('Versión 2026-12')).toBeVisible();
});

test('the footer of every page links the three legal pages', async ({ page }) => {
  await page.goto('/carta');
  const legal = page.getByRole('navigation', { name: 'Información legal' });
  await legal.getByRole('link', { name: 'Aviso legal' }).click();
  await expect(page).toHaveURL(/\/aviso-legal$/);
  await page.goto('/gl/carta');
  await page.getByRole('navigation', { name: 'Información legal' }).getByRole('link', { name: 'Política de privacidade' }).click();
  await expect(page).toHaveURL(/\/gl\/privacidad$/);
});
