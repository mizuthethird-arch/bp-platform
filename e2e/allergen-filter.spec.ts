import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';
import { signInSharedCustomer } from './helpers/shared-customer.ts';

test.afterEach(closeContexts);

const PUBLIC = 'https://public.bp.localhost';

test.use({ baseURL: PUBLIC });

interface Answer {
  status: number;
  body: Record<string, any>;
}

/** Calls the API from the page with its cookies and the CSRF token. */
function api(page: Page, method: string, path: string, body?: object): Promise<Answer> {
  return page.evaluate(
    async ([verb, url, json]) => {
      const csrf = () => document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      if (csrf() === '') await fetch('/api/v1/staff/auth/csrf');
      const response = await fetch(`/api/v1${url}`, {
        method: verb,
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf() },
        body: json || null,
      });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    [method, path, body ? JSON.stringify(body) : ''] as const,
  );
}

const island = (page: Page) => page.locator('[data-island="allergen-filter"]');
const dialog = (page: Page) => island(page).getByRole('dialog');
const visibleDishes = (page: Page) => page.locator('[data-dish]:not([hidden])');
const glutenDishes = (page: Page) => page.locator('[data-dish][data-allergens~="gluten"]:not([hidden])');

async function openFilter(page: Page): Promise<void> {
  await island(page).getByRole('button').first().click();
  await expect(dialog(page)).toBeVisible();
}

/** Closes the dialog with its last button, the one that shows the dishes left. */
async function closeFilter(page: Page): Promise<void> {
  await dialog(page).getByRole('button').last().click();
  await expect(dialog(page)).toBeHidden();
}

async function excludeGluten(page: Page): Promise<void> {
  await openFilter(page);
  await dialog(page).getByRole('button', { name: 'Gluten', exact: true }).click();
  await closeFilter(page);
}

async function signedIn(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext({ baseURL: PUBLIC })).newPage();
  await page.goto('/carta');
  await signInSharedCustomer((method, path, body) => api(page, method, path, body));
  return page;
}

test('a guest hides the dishes with gluten, and the filter survives a reload and applies on Hoy', async ({ page }) => {
  await page.goto('/carta');
  await expect(glutenDishes(page).first()).toBeVisible();
  await excludeGluten(page);
  await expect(glutenDishes(page)).toHaveCount(0);
  await expect(visibleDishes(page).first()).toBeVisible();
  await expect(island(page).getByRole('status')).toBeVisible();

  await page.reload();
  await expect(island(page).getByRole('status')).toBeVisible();
  await expect(glutenDishes(page)).toHaveCount(0);

  await page.goto('/hoy');
  await expect(island(page).getByRole('status')).toBeVisible();
  await expect(glutenDishes(page)).toHaveCount(0);
});

test('the filter of a customer is saved in the profile and applies on another device', async ({ browser }) => {
  const phone = await signedIn(browser);
  expect((await api(phone, 'PATCH', '/me/preferences', { allergen_filter: [] })).status).toBe(200);
  try {
    await phone.reload();
    await excludeGluten(phone);
    const saved = async () => (await api(phone, 'GET', '/me/preferences')).body['allergen_filter'];
    await expect.poll(saved).toEqual(['gluten']);

    const laptop = await signedIn(browser);
    await laptop.reload();
    await expect(island(laptop).getByRole('status')).toBeVisible();
    await expect(glutenDishes(laptop)).toHaveCount(0);
  } finally {
    await api(phone, 'PATCH', '/me/preferences', { allergen_filter: [] });
  }
});

for (const [lang, name] of [
  ['en', 'Spanish potato omelette'],
  ['pt', 'Tortilha de batata'],
] as const) {
  test(`the menu in ${lang} shows the translated dishes`, async ({ page }) => {
    await page.goto(`/${lang}/carta`);
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await expect(page.locator('.dish-name', { hasText: name }).first()).toBeVisible();
  });
}

for (const path of ['/carta', '/gl/carta', '/en/carta', '/pt/carta']) {
  test(`the 14 allergens can be excluded on ${path}`, async ({ page }) => {
    await page.goto(path);
    await openFilter(page);
    const toggles = dialog(page).locator('button[aria-pressed]');
    await expect(toggles).toHaveCount(14);
    for (const toggle of await toggles.all()) {
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    }
    await closeFilter(page);
    await expect(page.locator('[data-dish]:not([data-allergens=""]):not([data-bundle]):not([hidden])')).toHaveCount(0);
    await expect(visibleDishes(page).first()).toBeVisible();
  });
}

test('a tampered filter in the browser does not break the menu', async ({ page }) => {
  await page.goto('/carta');
  await page.evaluate((value) => localStorage.setItem('bp-allergens', value), '{"codes":["<img src=x>","unknown"],"saved":false}');
  await page.reload();
  await expect(visibleDishes(page).first()).toBeVisible();
  await openFilter(page);
  await expect(dialog(page).locator('button[aria-pressed="true"]')).toHaveCount(0);
});
