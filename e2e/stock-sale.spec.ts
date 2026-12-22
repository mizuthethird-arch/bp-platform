import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { startContainer, stopContainer } from './helpers/docker.ts';
import { lastFreePickup } from './helpers/pickup.ts';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';
const OWNER = 'encargado@example.com';
const PULPO_MILLI = 250_000;

interface Answer {
  status: number;
  body: Record<string, any>;
}

/** Calls the API from the page with its cookies, the CSRF token and any extra headers. */
function api(page: Page, method: string, path: string, body?: object, extra: Record<string, string> = {}): Promise<Answer> {
  return page.evaluate(
    async ([verb, url, json, more]) => {
      const csrf = () => document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      if (csrf() === '') await fetch('/api/v1/staff/auth/csrf');
      const response = await fetch(`/api/v1${url}`, {
        method: verb,
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf(), ...more },
        body: json || null,
      });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    [method, path, body ? JSON.stringify(body) : '', extra] as const,
  );
}

async function guest(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/api/v1/menu');
  return page;
}

async function owner(browser: Browser): Promise<Page> {
  const page = await guest(browser);
  const login = await api(page, 'POST', '/staff/auth/login', { email: OWNER, password: PASSWORD, remember_device: false });
  expect(login.status).toBe(200);
  return page;
}

/** Keeps every message of the console stream in window.feed. */
async function openFeed(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const store = window as unknown as { feed: unknown[] };
        store.feed = [];
        const socket = new WebSocket(`wss://${location.host}/api/v1/console/stream`);
        socket.onmessage = (message) => store.feed.push(JSON.parse(String(message.data)));
        socket.onopen = () => resolve();
        socket.onerror = () => reject(new Error('console stream refused'));
      }),
  );
}

const availabilityFeed = (page: Page, productId: string): Promise<boolean[]> =>
  page.evaluate(
    (id) =>
      (window as unknown as { feed: { type: string; data: { product_id: string; is_available: boolean } }[] }).feed
        .filter((message) => message.type === 'menu.availability' && message.data.product_id === id)
        .map((message) => message.data.is_available),
    productId,
  );

interface Dish {
  id: string;
  variant: string;
}

/** The first dish of the carta that is available, with its first variant. */
async function firstDish(page: Page): Promise<Dish> {
  const menu = await api(page, 'GET', '/menu');
  const items = (menu.body['categories'] as { items: { id: string; is_available: boolean; variants: { id: string }[] }[] }[]).flatMap(
    (category) => category.items,
  );
  const dish = items.find((item) => item.is_available);
  expect(dish).toBeDefined();
  return { id: String(dish?.id), variant: String(dish?.variants[0]?.id) };
}

const isAvailable = async (page: Page, id: string): Promise<boolean> => {
  const menu = await api(page, 'GET', '/menu');
  const items = (menu.body['categories'] as { items: { id: string; is_available: boolean }[] }[]).flatMap((category) => category.items);
  return items.find((item) => item.id === id)?.is_available ?? false;
};

async function levelOf(page: Page, itemId: string): Promise<number> {
  const stock = await api(page, 'GET', '/stock');
  return Number((stock.body['items'] as { id: string; on_hand_milli: number }[]).find((item) => item.id === itemId)?.on_hand_milli);
}

async function placeOrder(page: Page, dish: Dish, name: string): Promise<Answer> {
  const pickup = await lastFreePickup((path) => api(page, 'GET', path));
  expect(pickup).toBeDefined();
  const order = { items: [{ variant_id: dish.variant, qty: 1 }], pickup: String(pickup) };
  return api(page, 'POST', '/orders', { ...order, customer_name: name }, { 'Idempotency-Key': randomUUID() });
}

async function stockWith(page: Page, dish: Dish, grams: number): Promise<string> {
  const name = `Pulpo e2e ${randomUUID().slice(0, 8)}`;
  const item = await api(page, 'POST', '/stock/items', { name, unit: 'g', min_level_milli: 0 });
  expect(item.status).toBe(201);
  const id = String(item.body['id']);
  const entry = await api(page, 'POST', '/stock/movements', { stock_item_id: id, kind: 'in', quantity_milli: grams * 1000 }, { 'Idempotency-Key': randomUUID() });
  expect(entry.status).toBe(201);
  const recipe = await api(page, 'PUT', `/products/${dish.id}/recipe`, {
    product_name: 'Plato e2e',
    lines: [{ variant_id: dish.variant, stock_item_id: id, quantity_milli: PULPO_MILLI }],
  });
  expect(recipe.status).toBe(200);
  return id;
}

async function clean(page: Page, dish: Dish): Promise<void> {
  await api(page, 'PUT', `/products/${dish.id}/recipe`, { product_name: 'Plato e2e', lines: [] });
  await api(page, 'PATCH', `/products/${dish.id}/availability`, { is_available: true });
}

test.beforeEach(async ({ browser }) => {
  const staff = await owner(browser);
  expect((await api(staff, 'DELETE', '/venue/pause')).status).toBe(200);
  await staff.context().close();
});

test('two orders sell the dish out within 2 s, a cancel gives the stock back and a count adjusts it', async ({ browser }) => {
  test.setTimeout(120_000);
  const staff = await owner(browser);
  const dish = await firstDish(staff);
  const item = await stockWith(staff, dish, 500);
  await openFeed(staff);
  const customer = await guest(browser);
  try {
    const first = await placeOrder(customer, dish, 'Stock uno');
    expect(first.status).toBe(201);
    await expect.poll(() => levelOf(staff, item), { timeout: 5000 }).toBe(250_000);
    expect(await isAvailable(customer, dish.id)).toBe(true);

    const second = await placeOrder(customer, dish, 'Stock dos');
    expect(second.status).toBe(201);
    const secondAt = Date.now();
    await expect.poll(() => isAvailable(customer, dish.id), { timeout: 2000 }).toBe(false);
    await expect.poll(async () => (await availabilityFeed(staff, dish.id)).at(-1), { timeout: 2000 }).toBe(false);
    expect(Date.now() - secondAt).toBeLessThan(2500);
    expect(await levelOf(staff, item)).toBe(0);

    const refused = await placeOrder(customer, dish, 'Stock tres');
    expect(refused.status).not.toBe(201);

    const cancel = await api(staff, 'POST', `/orders/${String(second.body['id'])}/cancel`, { reason: 'e2e' });
    expect(cancel.status).toBe(200);
    await expect.poll(() => levelOf(staff, item), { timeout: 5000 }).toBe(250_000);
    await expect.poll(() => isAvailable(customer, dish.id), { timeout: 3000 }).toBe(true);

    const movements = await api(staff, 'GET', `/stock/movements?stock_item_id=${item}`);
    expect((movements.body['movements'] as { kind: string }[]).map((movement) => movement.kind).sort()).toEqual(['in', 'return', 'sale', 'sale']);

    const left = await api(staff, 'GET', '/stock/counts/current');
    if (left.status === 200) await api(staff, 'POST', `/stock/counts/${String(left.body['id'])}/close`, { skip_uncounted: true });
    const count = await api(staff, 'POST', '/stock/counts');
    expect(count.status).toBe(201);
    const counted = 150_000;
    const lines = (count.body['lines'] as { stock_item_id: string; expected_milli: number }[]).map((line) => ({
      stock_item_id: line.stock_item_id,
      counted_milli: line.stock_item_id === item ? counted : line.expected_milli,
    }));
    const filled = await api(staff, 'PUT', `/stock/counts/${String(count.body['id'])}/lines`, { lines });
    expect(filled.status).toBe(200);
    const closed = await api(staff, 'POST', `/stock/counts/${String(count.body['id'])}/close`, {});
    expect(closed.status).toBe(200);
    expect(await levelOf(staff, item)).toBe(counted);
    const after = await api(staff, 'GET', `/stock/movements?stock_item_id=${item}&kind=count`);
    expect((after.body['movements'] as { delta_milli: number }[]).map((movement) => movement.delta_milli)).toEqual([-100_000]);
    await expect.poll(() => isAvailable(customer, dish.id), { timeout: 3000 }).toBe(false);
  } finally {
    await clean(staff, dish);
  }
});

test('with bp-inventory stopped the saga cancels the order and no pickup place stays taken', async ({ browser }) => {
  test.setTimeout(120_000);
  const staff = await owner(browser);
  const dish = await firstDish(staff);
  await stockWith(staff, dish, 500);
  const customer = await guest(browser);
  const pickup = String(await lastFreePickup((path) => api(customer, 'GET', path)));
  const remaining = async (): Promise<number> => {
    const date = pickup.slice(0, 10);
    const slots = (await api(customer, 'GET', `/pickup-slots?date=${date}`)).body['slots'] as { starts_at: string; remaining: number }[];
    return Number(slots.find((slot) => slot.starts_at === pickup)?.remaining);
  };
  const before = await remaining();
  await stopContainer('bp-platform-inventory-1');
  try {
    const placed = await placeOrder(customer, dish, 'Sin inventario');
    expect(placed.status).toBe(201);
    const id = String(placed.body['id']);
    const token = String(placed.body['tracking_token']);
    await expect
      .poll(async () => (await api(customer, 'GET', `/orders/${id}`, undefined, { 'X-Tracking-Token': token })).body['status'], { timeout: 30_000 })
      .toBe('cancelled');
    const read = await api(customer, 'GET', `/orders/${id}`, undefined, { 'X-Tracking-Token': token });
    await expect.poll(remaining, { timeout: 5000 }).toBe(before);
  } finally {
    await startContainer('bp-platform-inventory-1');
    await expect.poll(async () => (await api(staff, 'GET', '/stock')).status, { timeout: 90_000 }).toBe(200);
    await clean(staff, dish);
  }
});
