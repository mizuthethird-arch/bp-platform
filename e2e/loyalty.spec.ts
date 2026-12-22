import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { lastFreePickup } from './helpers/pickup.ts';
import { watchEvents } from './helpers/rabbit.ts';
import { signInSharedCustomer } from './helpers/shared-customer.ts';
import { ensureOpenShift } from './helpers/shift.ts';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';
const OWNER = 'encargado@example.com';
const DEFAULT_PROGRAM = { stamps_required: 10, reward_label: 'Una ración gratis', active: true };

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

async function page(browser: Browser): Promise<Page> {
  const opened = await (await browser.newContext()).newPage();
  await opened.goto('/api/v1/menu');
  return opened;
}

async function owner(browser: Browser): Promise<Page> {
  const staff = await page(browser);
  expect((await api(staff, 'POST', '/staff/auth/login', { email: OWNER, password: PASSWORD, remember_device: false })).status).toBe(200);
  await ensureOpenShift(staff);
  return staff;
}

/** The signed-in customer orders one portion and the staff move the order to collected. */
async function collectedOrder(customer: Page, staff: Page): Promise<void> {
  const menu = await api(customer, 'GET', '/menu');
  const items = (menu.body['categories'] as { items: { is_available: boolean; variants: { id: string }[] }[] }[]).flatMap((category) => category.items);
  const variant = items.find((item) => item.is_available && item.variants.length > 0)?.variants[0]?.id;
  const pickup = await lastFreePickup((path) => api(customer, 'GET', path));
  const placed = await api(customer, 'POST', '/orders', { items: [{ variant_id: variant, qty: 1 }], pickup, customer_name: 'Sellos' });
  expect(placed.status, JSON.stringify(placed.body)).toBe(201);
  for (const to of ['preparing', 'ready', 'collected']) {
    expect((await api(staff, 'POST', `/orders/${String(placed.body['id'])}/status`, { to })).status).toBe(200);
  }
}

const card = async (customer: Page) => (await api(customer, 'GET', '/me/loyalty')).body;

test('collected orders fill the stamp card, the bar redeems the reward once, and loyalty.stamp_added goes out', async ({ browser }) => {
  const staff = await owner(browser);
  expect((await api(staff, 'DELETE', '/venue/pause')).status).toBe(200);
  const program = { stamps_required: 2, reward_label: 'Un pincho gratis', active: true };
  expect((await api(staff, 'PUT', '/loyalty/program', program)).body).toEqual(program);
  try {
    const customer = await page(browser);
    await signInSharedCustomer((method, path, body) => api(customer, method, path, body));
    const before = await card(customer);
    const stamps = await watchEvents('loyalty.stamp_added');

    await collectedOrder(customer, staff);
    await collectedOrder(customer, staff);

    await expect.poll(async () => (await card(customer))['rewards_available'], { timeout: 15_000 }).toBe(before['rewards_available'] + 1);
    const after = await card(customer);
    expect(after).toMatchObject({ stamps_required: 2, reward_label: 'Un pincho gratis', active: true });
    await expect.poll(async () => (await stamps()).length, { timeout: 15_000 }).toBe(2);
    expect((await stamps())[1]?.data).toMatchObject({ card_id: after['card_id'], rewards_available: after['rewards_available'] });

    for (let left = Number(after['rewards_available']); left > 0; left -= 1) {
      expect((await api(staff, 'POST', `/loyalty/cards/${String(after['card_id'])}/redeem`)).status).toBe(200);
    }
    const again = await api(staff, 'POST', `/loyalty/cards/${String(after['card_id'])}/redeem`);
    expect(again.status).toBe(409);
    expect(again.body['error']['code']).toBe('already_redeemed');
    expect((await card(customer))['rewards_available']).toBe(0);
  } finally {
    expect((await api(staff, 'PUT', '/loyalty/program', DEFAULT_PROGRAM)).status).toBe(200);
  }
});

test('the stamp card needs a customer session and the loyalty settings need staff', async ({ browser }) => {
  const visitor = await page(browser);
  expect((await api(visitor, 'GET', '/me/loyalty')).status).toBe(401);
  expect((await api(visitor, 'PUT', '/loyalty/program', DEFAULT_PROGRAM)).status).toBe(401);
  expect((await api(visitor, 'POST', `/loyalty/cards/${randomUUID()}/redeem`)).status).toBe(401);
});
