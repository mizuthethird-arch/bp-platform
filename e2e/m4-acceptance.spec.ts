import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { restartContainer } from './helpers/docker.ts';
import { lastFreePickup } from './helpers/pickup.ts';
import { ensureOpenShift } from './helpers/shift.ts';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';
const OWNER = 'encargado@example.com';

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
  await ensureOpenShift(page);
  expect((await api(page, 'DELETE', '/venue/pause')).status).toBe(200);
  return page;
}

/** Counts the oscillators the console starts, one pair per chime. */
async function spyOnSound(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __notes: number };
    w.__notes = 0;
    const original = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function (this: AudioContext) {
      w.__notes += 1;
      return original.call(this);
    };
  });
}

const notesPlayed = (page: Page) => page.evaluate(() => (window as unknown as { __notes: number }).__notes);

async function placeOrder(page: Page, name: string): Promise<{ id: string; total: number; at: number }> {
  const menu = await api(page, 'GET', '/menu');
  const categories = menu.body['categories'] as { items: { is_available: boolean; variants: { id: string }[] }[] }[];
  const variant = categories.flatMap((category) => category.items).find((item) => item.is_available)?.variants[0]?.id;
  const pickup = await lastFreePickup((path) => api(page, 'GET', path));
  const placed = await api(
    page,
    'POST',
    '/orders',
    { items: [{ variant_id: String(variant), qty: 1 }], pickup: String(pickup), customer_name: name },
    { 'Idempotency-Key': randomUUID() },
  );
  expect(placed.status).toBe(201);
  return { id: String(placed.body['id']), total: Number(placed.body['total_cents']), at: Date.now() };
}

test('M4: a new app order shows on the tablet within 1 s with sound, is collected and paid', async ({ browser }) => {
  const staff = await owner(browser);
  await spyOnSound(staff);
  await staff.goto('/console');
  await staff.getByRole('button', { name: 'Activar sonido' }).click();
  await expect(staff.getByText('En línea')).toBeVisible();

  const name = `M4 ${randomUUID().slice(0, 6)}`;
  const order = await placeOrder(await guest(browser), name);
  const card = staff.getByRole('article').filter({ hasText: name });
  await expect(card).toBeVisible({ timeout: 1000 });
  expect(Date.now() - order.at).toBeLessThan(1000);
  expect(await notesPlayed(staff)).toBeGreaterThanOrEqual(2);

  await card.getByRole('button', { name: /^Empezar a preparar/ }).click();
  await card.getByRole('button', { name: /^Marcar listo/ }).click();
  await card.getByRole('button', { name: /^Entregado/ }).click();
  await expect(card).toHaveCount(0);
  await expect.poll(async () => (await api(staff, 'GET', `/orders/${order.id}`)).body['status']).toBe('collected');

  const paid = await api(staff, 'POST', `/orders/${order.id}/payments`, { method: 'cash', amount_cents: order.total }, { 'Idempotency-Key': randomUUID() });
  expect(paid.status).toBe(201);
  const bill = (await api(staff, 'GET', `/orders/${order.id}/bill`)).body;
  expect(bill['paid_cents']).toBe(order.total);
  expect(bill['due_cents']).toBe(0);
});

test('M4: the console survives a realtime restart and shows the next order live', async ({ browser }) => {
  const staff = await owner(browser);
  await staff.goto('/console');
  await expect(staff.getByText('En línea')).toBeVisible();

  await restartContainer('bp-platform-realtime-1');
  await expect(staff.getByText('Sin conexión').first()).toBeVisible({ timeout: 15_000 });
  await expect(staff.getByText('En línea')).toBeVisible({ timeout: 60_000 });

  const name = `Tras reinicio ${randomUUID().slice(0, 6)}`;
  await placeOrder(await guest(browser), name);
  await expect(staff.getByRole('article').filter({ hasText: name })).toBeVisible({ timeout: 5000 });
});
