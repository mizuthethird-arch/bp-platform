import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';
import { keepBarOpen } from './helpers/open-all-day.ts';
import { ensureOpenShift } from './helpers/shift.ts';

test.afterEach(closeContexts);

keepBarOpen();

const PASSWORD = 'Str0ng!Pass#1';
const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];

interface Answer {
  status: number;
  body: Record<string, any>;
}

interface Size {
  id: string;
  price_cents: number;
  offers: { price_cents: number; channels: string[] }[];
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
  const page = await (await browser.newContext()).newPage();
  await page.goto('/api/v1/menu');
  return page;
}

async function signedIn(browser: Browser, email: string): Promise<Page> {
  const page = await visitor(browser);
  expect((await api(page, 'POST', '/staff/auth/login', { email, password: PASSWORD, remember_device: false })).status).toBe(200);
  return page;
}

async function sizeOf(page: Page, id?: string): Promise<Size> {
  const { body } = await api(page, 'GET', '/menu');
  const dishes = (body['categories'] as { items: { is_available: boolean; modifier_groups?: { min_choices: number }[]; variants: Size[] }[] }[]).flatMap((category) => category.items);
  const free = dishes.filter((dish) => dish.is_available && !(dish.modifier_groups ?? []).some((group) => group.min_choices > 0));
  const sizes = (id === undefined ? free : dishes).flatMap((dish) => dish.variants);
  const size = sizes.find((item) => (id === undefined ? item.price_cents > 200 : item.id === id));
  if (size === undefined) throw new Error('the menu has no size to order');
  return size;
}

const ruleFor = (size: Size, change: object = {}) => ({
  name: `Hora feliz ${randomUUID().slice(0, 8)}`,
  kind: 'fixed',
  value: 150,
  scope: 'variant',
  target_id: size.id,
  days: EVERY_DAY,
  starts_at: '00:00',
  ends_at: '24:00',
  channels: ['app'],
  is_active: true,
  ...change,
});

test('a price by time is charged on the channels it names, and stops when it is paused', async ({ browser }) => {
  const staff = await signedIn(browser, 'encargado@example.com');
  await ensureOpenShift(staff);
  const guest = await visitor(browser);
  const size = await sizeOf(guest);
  const cart = { items: [{ variant_id: size.id, qty: 2 }], pickup: 'asap' };
  const rule = ruleFor(size);
  const created = await api(staff, 'POST', '/price-rules', rule);
  expect(created.status, JSON.stringify(created.body)).toBe(200);
  try {
    const listed = (await api(staff, 'GET', '/admin/price-rules')).body;
    expect(JSON.stringify(listed)).toContain(rule.name);
    expect((await sizeOf(guest, size.id)).offers).toContainEqual(expect.objectContaining({ price_cents: 150, channels: ['app'] }));
    await expect.poll(async () => (await api(guest, 'POST', '/orders/quote', cart)).body['total_cents'], { timeout: 15_000 }).toBe(300);
    expect((await api(guest, 'POST', '/orders/quote', { ...cart, pickup: 'table' })).body['total_cents']).toBe(size.price_cents * 2);
    const placed = await api(guest, 'POST', '/orders', { ...cart, customer_name: 'T262' });
    expect(placed.status, JSON.stringify(placed.body)).toBe(201);
    expect(placed.body['total_cents']).toBe(300);
  } finally {
    expect((await api(staff, 'PUT', `/price-rules/${String(created.body['id'])}`, { ...rule, is_active: false })).status).toBe(200);
  }
  await expect.poll(async () => (await api(guest, 'POST', '/orders/quote', cart)).body['total_cents'], { timeout: 15_000 }).toBe(size.price_cents * 2);
});

test('a rule that cannot work is refused', async ({ browser }) => {
  const staff = await signedIn(browser, 'encargado@example.com');
  const size = await sizeOf(staff);
  for (const change of [{ starts_at: '20:00', ends_at: '18:00' }, { kind: 'percent', value: 101 }, { days: [] }, { channels: ['web'] }, { scope: 'all' }]) {
    expect((await api(staff, 'POST', '/price-rules', ruleFor(size, change))).status, JSON.stringify(change)).toBe(422);
  }
});

test('a guest and a kitchen account cannot read or change the rules', async ({ browser }) => {
  const guest = await visitor(browser);
  const kitchen = await signedIn(browser, 'cocina@example.com');
  const size = await sizeOf(guest);
  for (const [method, path] of [
    ['GET', '/admin/price-rules'],
    ['POST', '/price-rules'],
    ['PUT', '/price-rules/x'],
  ] as const) {
    const body = method === 'GET' ? undefined : ruleFor(size);
    expect((await api(guest, method, path, body)).status, path).toBe(401);
    expect((await api(kitchen, method, path, body)).status, path).toBe(403);
  }
});

test('anyone reads the opening hours, and nobody without a session changes them', async ({ browser }) => {
  const guest = await visitor(browser);
  const hours = await api(guest, 'GET', '/venue/public-hours');
  expect(hours.status).toBe(200);
  expect(Object.keys(hours.body).sort()).toEqual(['closures', 'weekly']);
  expect(hours.body['weekly']).toHaveLength(7);
  expect((await api(guest, 'GET', '/venue/hours')).status).toBe(401);
  expect((await api(guest, 'PUT', '/venue/hours', { days: [] })).status).toBe(401);
});
