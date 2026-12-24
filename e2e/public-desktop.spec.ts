import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';
import { keepBarOpen } from './helpers/open-all-day.ts';

test.afterEach(closeContexts);

const PUBLIC = 'https://public.bp.localhost';
const PAGES = ['/', '/carta', '/hoy', '/agenda', '/historia', '/visitanos', '/pedir', '/entrar', '/privacidad'];

keepBarOpen();

const columnOf = async (page: Page, selector: string) => {
  const box = await page.locator(selector).first().boundingBox();
  expect(box, selector).not.toBeNull();
  return box as { x: number; y: number; width: number };
};

async function addDish(page: Page): Promise<void> {
  await page.goto(`${PUBLIC}/carta`);
  await page.locator('button[data-add]:not([disabled])').first().click({ timeout: 8000 });
}

for (const width of [768, 1024, 1440, 1920]) {
  test(`no page scrolls sideways at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const path of PAGES.flatMap((route) => [route, `/gl${route}`])) {
      await page.goto(`${PUBLIC}${path}`);
      await expect(page.locator('[data-island="cart"] a')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0);
    }
  });
}

test.describe('at 1440', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('the header leads to every section and marks the current one', async ({ page }) => {
    await page.goto(PUBLIC);
    const sections = page.getByRole('navigation', { name: 'Secciones' });
    for (const [name, path] of [['Carta', '/carta'], ['Agenda', '/agenda'], ['Historia', '/historia'], ['Visítanos', '/visitanos']] as const) {
      await sections.getByRole('link', { name }).click();
      await expect(page).toHaveURL(`${PUBLIC}${path}`);
      await expect(sections.locator('[aria-current="page"]')).toHaveText(name);
    }
    await page.getByRole('banner').getByRole('link', { name: 'Pedir para recoger' }).click();
    await expect(page).toHaveURL(`${PUBLIC}/carta`);
  });

  test('a guest orders with the summary beside the carta, the checkout and the tracking', async ({ page }) => {
    await addDish(page);
    const summary = page.locator('[data-island="cart-summary"]');
    await expect(summary.getByRole('heading', { name: 'Tu pedido' })).toBeVisible();
    expect((await columnOf(page, '.carta-side')).x).toBeLessThan((await columnOf(page, '.carta-list')).x);
    await summary.getByRole('link', { name: 'Hacer el pedido' }).click();
    await expect(page.locator('.sum.tot')).toContainText('€');
    expect((await columnOf(page, '.co-steps')).x).toBeLessThan((await columnOf(page, '.co-lines')).x);
    await page.getByLabel('Nombre').fill('Desktop Ana');
    await page.getByRole('button', { name: 'Hacer el pedido' }).click();
    await expect(page.locator('.bignum')).toHaveText(/^\d+$/, { timeout: 10_000 });
    expect((await columnOf(page, '.track-main')).x).toBeLessThan((await columnOf(page, '.track-side')).x);
  });

  test('the keyboard walks the header in order with a visible focus', async ({ page }) => {
    await page.goto(PUBLIC);
    await expect(page.locator('[data-island="cart"] a')).toBeVisible();
    const seen: string[] = [];
    for (let step = 0; step < 15; step += 1) {
      await page.keyboard.press('Tab');
      const focus = await page.evaluate(() => {
        const element = document.activeElement as HTMLElement;
        return { name: element.getAttribute('aria-label') ?? element.innerText, outline: getComputedStyle(element).outlineWidth };
      });
      expect(focus.outline, focus.name).toBe('3px');
      seen.push(focus.name);
    }
    expect(seen).toEqual(['Bar Praza', 'Inicio', 'Carta', 'Hoy', 'Agenda', 'Historia', 'Visítanos', 'Reservar', 'ES', 'GL', 'EN', 'PT', 'Cuenta', 'Ver pedido', 'Pedir para recoger']);
  });

  test('axe finds nothing on any page', async ({ page }) => {
    await addDish(page);
    for (const path of PAGES) {
      await page.goto(`${PUBLIC}${path}`);
      await expect(page.locator('[data-island="cart"] a')).toBeVisible();
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map(({ id, nodes }) => `${path} ${id} ${nodes[0]?.target.join(' ') ?? ''}`)).toEqual([]);
    }
  });
});
