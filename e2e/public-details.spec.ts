import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';
import { keepBarOpen } from './helpers/open-all-day.ts';
import { ensureOpenShift } from './helpers/shift.ts';

test.afterEach(closeContexts);

keepBarOpen();

const PUBLIC = 'https://public.bp.localhost';
const PASSWORD = 'Str0ng!Pass#1';
const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];

interface Answer {
  status: number;
  body: Record<string, any>;
}

/** Calls the API from the page with its cookies, the CSRF token and a fresh Idempotency-Key. */
function api(page: Page, method: string, path: string, body?: object): Promise<Answer> {
  return page.evaluate(
    async ([verb, url, json, idempotency]) => {
      const csrf = () => document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      if (csrf() === '') await fetch('/api/v1/staff/auth/csrf');
      const response = await fetch(`/api/v1${url}`, {
        method: verb,
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf(), 'Idempotency-Key': idempotency },
        body: json || null,
      });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    [method, path, body ? JSON.stringify(body) : '', randomUUID()] as const,
  );
}

async function owner(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/api/v1/menu');
  const login = { email: 'encargado@example.com', password: PASSWORD, remember_device: false };
  expect((await api(page, 'POST', '/staff/auth/login', login)).status).toBe(200);
  await ensureOpenShift(page);
  return page;
}

const cents = (text: string): number => Number(text.replace(/[^\d,]/g, '').replace(',', ''));
const refresh = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('focus')));

/** Opens the page of the first dish of the carta with several sizes and no options, and answers its id. */
async function openDish(page: Page): Promise<string> {
  await page.goto(`${PUBLIC}/carta`);
  const card = page.locator('.carta-list section[aria-labelledby^="cat-"] [data-dish]:not(.is-sold-out):not(:has([data-group])):has(button[data-add] + button[data-add])').first();
  const id = String(await card.getAttribute('data-dish'));
  await card.locator('.dish-name a').click();
  await expect(page).toHaveURL(new RegExp(`/carta/${id}/?$`));
  return id;
}

test('a guest opens a dish, chooses the size and the quantity, and orders with a promo code', async ({ browser, page }) => {
  const staff = await owner(browser);
  const code = `PRAZA${randomUUID().slice(0, 6).toUpperCase()}`;
  expect((await api(staff, 'POST', '/promotions', { code, kind: 'percent', value: 10, max_redemptions: 1 })).status).toBe(201);

  await openDish(page);
  await expect(page.locator('.dish-page')).toContainText('Reglamento (UE) 1169/2011');
  const size = page.locator('.sizes .opt').nth(1);
  const price = cents(await size.locator('.price').innerText());
  await size.click();
  await page.getByRole('button', { name: 'Añadir uno' }).click();
  await expect(page.locator('[data-total]')).toHaveText(new RegExp(`^${String(Math.floor((price * 2) / 100))},`));
  await page.locator('button[data-add]').click();
  await page.locator('[data-added] a').click();
  await expect(page).toHaveURL(/\/pedir\/?$/);
  await expect(page.locator('.line .price')).toContainText('€');

  const total = page.locator('.sum.tot span').last();
  await expect(total).toContainText('€');
  expect(cents(await total.innerText())).toBe(price * 2);
  await page.getByLabel('Código promocional').fill('NO-EXISTE');
  await page.getByRole('button', { name: 'Aplicar' }).click();
  await expect(page.getByText('Este código no existe.')).toBeVisible();
  await page.getByLabel('Código promocional').fill(code);
  await page.getByRole('button', { name: 'Aplicar' }).click();
  await expect(page.getByText(`${code} aplicado`)).toBeVisible();
  const reduced = cents(await total.innerText());
  expect(reduced).toBe(price * 2 - Math.floor((price * 2) / 10));

  await page.getByLabel('Nombre').fill('Promo web');
  await page.getByRole('button', { name: 'Hacer el pedido' }).click();
  await expect(page).toHaveURL(/\/pedido\?id=/);
  const saved = JSON.parse((await page.evaluate(() => localStorage.getItem('bp-last-order'))) ?? '{}') as { id: string };
  await expect.poll(async () => (await api(staff, 'GET', `/orders/${saved.id}`)).body['total_cents']).toBe(reduced);
});

test('a price by time shows struck through on the open pages and is what the guest pays', async ({ browser, page }) => {
  const staff = await owner(browser);
  const id = await openDish(page);
  const rule = { name: `Hora feliz ${randomUUID().slice(0, 8)}`, kind: 'percent', value: 50, scope: 'product', target_id: id, days: EVERY_DAY, starts_at: '00:00', ends_at: '24:00', channels: ['app'], is_active: true };
  const first = page.locator('.sizes .opt').first();
  const normal = cents(await first.locator('.price').innerText());
  const created = await api(staff, 'POST', '/price-rules', rule);
  expect(created.status, JSON.stringify(created.body)).toBe(200);
  try {
    await refresh(page);
    await expect(first.locator('s')).toBeVisible({ timeout: 8000 });
    const half = Math.round(normal / 2);
    await expect.poll(async () => cents(await page.locator('[data-total]').innerText())).toBe(half);
    await page.locator('button[data-add]').click();
    await expect(async () => {
      await page.goto(`${PUBLIC}/pedir`);
      await expect(page.locator('.sum.tot span').last()).toContainText('€');
      expect(cents(await page.locator('.sum.tot span').last().innerText())).toBe(half);
    }).toPass({ timeout: 15_000 });
    await page.goto(`${PUBLIC}/carta`);
    await expect(page.locator(`[data-dish="${id}"] .dish-price s`).first()).toBeVisible({ timeout: 8000 });
  } finally {
    expect((await api(staff, 'PUT', `/price-rules/${String(created.body['id'])}`, { ...rule, is_active: false })).status).toBe(200);
  }
  await refresh(page);
  await expect(page.locator(`[data-dish="${id}"] .dish-price s`)).toHaveCount(0, { timeout: 8000 });
});

test('Visítanos shows the hours of the panel without a new build, with a special day', async ({ browser, page }) => {
  const staff = await owner(browser);
  await page.goto(`${PUBLIC}/visitanos`);
  await expect(page.locator('.hours .hrs')).toContainText('06:00–05:59');
  await expect(page.locator('.hours .tag')).toHaveText('Abierto');
  const date = new Date(Date.now() + 40 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const closure = await api(staff, 'POST', '/venue/closures', { date, closed_all_day: true, note: 'e2e: private note' });
  expect(closure.status, JSON.stringify(closure.body)).toBe(200);
  try {
    await expect(async () => {
      await refresh(page);
      await expect(page.locator('.hours .banner')).toContainText('cerrado', { timeout: 1000 });
    }).toPass({ timeout: 15_000 });
    await expect(page.locator('body')).not.toContainText('private note');
  } finally {
    await api(staff, 'DELETE', `/venue/closures/${String(closure.body['id'])}`);
  }
});

for (const [name, width, height] of [
  ['a phone', 390, 844],
  ['a desktop', 1440, 900],
] as const) {
  test(`the new parts fit on ${name} and pass the accessibility check`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openDish(page);
    const dish = new URL(page.url()).pathname;
    for (const path of [dish, `/en${dish}`, '/visitanos', '/historia', '/pt/historia']) {
      await page.goto(`${PUBLIC}${path}`);
      await expect(page.getByRole('heading', { level: 1 }), path).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), path).toBeLessThanOrEqual(0);
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(violations.map((violation) => `${path} ${violation.id}: ${violation.nodes[0]?.html ?? ''}`)).toEqual([]);
    }
    await page.goto(`${PUBLIC}/historia`);
    await expect(page.locator('blockquote')).toContainText('El camarero es la casa.');
  });
}
