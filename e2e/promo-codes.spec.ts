import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { ensureOpenShift } from './helpers/shift.ts';
import { keepBarOpen } from './helpers/open-all-day.ts';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

keepBarOpen();

const PASSWORD = 'Str0ng!Pass#1';
const OWNER = 'encargado@example.com';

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

async function visitor(browser: Browser): Promise<Page> {
  const opened = await (await browser.newContext()).newPage();
  await opened.goto('/api/v1/menu');
  return opened;
}

async function owner(browser: Browser): Promise<Page> {
  const staff = await visitor(browser);
  expect((await api(staff, 'POST', '/staff/auth/login', { email: OWNER, password: PASSWORD, remember_device: false })).status).toBe(200);
  await ensureOpenShift(staff);
  expect((await api(staff, 'DELETE', '/venue/pause')).status).toBe(200);
  return staff;
}

const newCode = (prefix: string) => `${prefix}${randomUUID().slice(0, 8).toUpperCase()}`;

async function cartOf(page: Page) {
  const menu = await api(page, 'GET', '/menu');
  const items = (menu.body['categories'] as { items: { is_available: boolean; variants: { id: string }[] }[] }[]).flatMap((category) => category.items);
  const variant = items.find((item) => item.is_available && item.variants.length > 0)?.variants[0]?.id;
  return { items: [{ variant_id: variant, qty: 1 }], pickup: 'asap' };
}

test('a promo code lowers the quote and the order, and each order counts once against its limit', async ({ browser }) => {
  const staff = await owner(browser);
  const guest = await visitor(browser);
  const cart = await cartOf(guest);
  const plain = await api(guest, 'POST', '/orders/quote', cart);
  expect(plain.status, JSON.stringify(plain.body)).toBe(200);
  expect(plain.body).toMatchObject({ discount_cents: 0, warnings: [] });
  const subtotal = Number(plain.body['subtotal_cents']);

  const code = newCode('AMIGOS');
  const created = await api(staff, 'POST', '/promotions', { code: code.toLowerCase(), kind: 'percent', value: 50, max_redemptions: 1 });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  expect(created.body['code']).toBe(code);
  expect((await api(staff, 'POST', '/promotions', { code, kind: 'fixed', value: 100 })).body['error']['code']).toBe('code_taken');

  const check = await api(guest, 'POST', '/orders/quote/promo', { code, subtotal_cents: subtotal });
  expect(check.status).toBe(200);
  expect(check.body).toMatchObject({ discount_cents: Math.floor(subtotal / 2), total_cents: subtotal - Math.floor(subtotal / 2) });

  const quoted = await api(guest, 'POST', '/orders/quote', { ...cart, promo_code: code });
  expect(quoted.body).toMatchObject({ discount_cents: Math.floor(subtotal / 2), warnings: [] });
  expect(Number(quoted.body['total_cents'])).toBe(subtotal - Math.floor(subtotal / 2));

  const placed = await api(guest, 'POST', '/orders', { ...cart, promo_code: code, customer_name: 'Promo' });
  expect(placed.status, JSON.stringify(placed.body)).toBe(201);
  expect(placed.body['total_cents']).toBe(quoted.body['total_cents']);

  await expect
    .poll(async () => (await api(guest, 'POST', '/orders/quote', { ...cart, promo_code: code })).body['error']?.['code'], { timeout: 15_000 })
    .toBe('promo_used_up');
});

test('a code that is unknown, expired or under its minimum basket is refused, and creating codes needs staff', async ({ browser }) => {
  const staff = await owner(browser);
  const guest = await visitor(browser);
  const cart = await cartOf(guest);
  const expired = newCode('VIEJO');
  const minimum = newCode('MINIMO');
  expect((await api(staff, 'POST', '/promotions', { code: expired, kind: 'fixed', value: 100, ends_at: '2020-01-01T00:00:00.000Z' })).status).toBe(201);
  expect((await api(staff, 'POST', '/promotions', { code: minimum, kind: 'fixed', value: 100, min_basket_cents: 9_999_900 })).status).toBe(201);

  const refusals: [string, string][] = [
    [newCode('NOPE'), 'promo_invalid'],
    [expired, 'promo_expired'],
    [minimum, 'promo_min_basket'],
  ];
  for (const [code, reason] of refusals) {
    const quote = await api(guest, 'POST', '/orders/quote', { ...cart, promo_code: code });
    expect([quote.status, quote.body['error']['code']]).toEqual([409, reason]);
  }
  expect((await api(guest, 'POST', '/promotions', { code: newCode('X'), kind: 'fixed', value: 100 })).status).toBe(401);
});
