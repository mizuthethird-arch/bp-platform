import { expect, test } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

test.use({ baseURL: 'https://public.bp.localhost' });

for (const path of ['/carta', '/gl/carta', '/en/carta', '/pt/carta']) {
  test(`the filter of ${path} hides the dishes with the allergen chosen and remembers it`, async ({ page }) => {
    await page.goto(path);
    const button = page.locator('.allergen-filter .btn').first();
    const withMolluscs = page.locator('.carta-list [data-dish][data-allergens~="moluscos"]');
    const all = await page.locator('.carta-list [data-dish]:not([hidden])').count();
    const excluded = await withMolluscs.count();
    expect(excluded).toBeGreaterThan(0);
    await button.click();
    await page.getByRole('dialog').locator('.chip').filter({ hasText: /Moluscos|Molluscs/ }).click();
    await page.keyboard.press('Escape');
    await expect(withMolluscs.first()).toBeHidden();
    await expect(page.locator('.carta-list [data-dish]:not([hidden])')).toHaveCount(all - excluded);
    await page.reload();
    await expect(page.locator('.chip-remove')).toHaveCount(1);
    await expect(withMolluscs.first()).toBeHidden();
    await page.locator('.chip-remove').click();
    await expect(withMolluscs.first()).toBeVisible();
  });
}
