import { expect, test } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

test('the agenda and the Historia pages are prerendered in both languages', async ({ page }) => {
  await page.goto('/agenda');
  await expect(page.getByRole('heading', { name: 'Próximos en la praza' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Secciones' }).getByRole('link', { name: 'Historia' })).toBeVisible();

  await page.goto('/gl/agenda');
  await expect(page.getByRole('heading', { name: 'Próximos na praza' })).toBeVisible();

  await page.goto('/gl/historia');
  await expect(page.locator('main.pbody')).not.toBeEmpty();
});
