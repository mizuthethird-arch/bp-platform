import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { ageOrder } from './helpers/notify-db.ts';
import { lastFreePickup } from './helpers/pickup.ts';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';

interface Answer {
  status: number;
  body: Record<string, any>;
}

function api(page: Page, method: string, path: string, body?: object, extra: Record<string, string> = {}): Promise<Answer> {
  return page.evaluate(
    async ([verb, url, json, more]) => {
      const csrf = () => document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      if (csrf() === '') await fetch('/api/v1/staff/auth/csrf');
      const response = await fetch(`/api/v1${url}`, {
        method: verb,
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf(), ...JSON.parse(more) },
        body: json || null,
      });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    [method, path, body ? JSON.stringify(body) : '', JSON.stringify(extra)] as const,
  );
}

async function owner(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/login');
  expect((await api(page, 'POST', '/staff/auth/login', { email: 'encargado@example.com', password: PASSWORD })).status).toBe(200);
  return page;
}

async function placeGuestOrder(page: Page, name: string): Promise<string> {
  const menu = await api(page, 'GET', '/menu');
  const items = (menu.body['categories'] as { items: { is_available: boolean; variants: { id: string }[] }[] }[]).flatMap((category) => category.items);
  const variant = items.find((item) => item.is_available)?.variants[0]?.id;
  const pickup = await lastFreePickup((path) => api(page, 'GET', path));
  const placed = await api(page, 'POST', '/orders', { items: [{ variant_id: variant, qty: 1 }], pickup, customer_name: name }, { 'Idempotency-Key': randomUUID() });
  expect(placed.status).toBe(201);
  return String(placed.body['id']);
}

test('the owner reads the default alert rules and anyone else is refused', async ({ browser }) => {
  const staff = await owner(browser);
  const read = await api(staff, 'GET', '/alert-rules');
  expect(read.status).toBe(200);
  const rules = read.body['rules'] as { event: string; channel: string; threshold_min: number; enabled: boolean }[];
  expect(rules.map((rule) => `${rule.event}/${rule.channel}`).sort()).toEqual([
    ...['customer.erasure_requested', 'order.created', 'order.late', 'print.failed'].flatMap((event) => [`${event}/push`, `${event}/sound`]),
    'reservation.created/push',
    'stock.low/push',
    'stock.low/sound',
  ]);
  expect(rules.find((rule) => rule.event === 'order.late' && rule.channel === 'sound')).toMatchObject({ threshold_min: 10, enabled: true });

  const anonymous = await (await browser.newContext()).newPage();
  await anonymous.goto('/api/v1/menu');
  expect((await api(anonymous, 'GET', '/alert-rules')).status).toBe(401);
});

test('an order still new after 10 minutes is flagged late on the console without a reload', async ({ browser }) => {
  test.setTimeout(120_000);
  const staff = await owner(browser);
  await staff.goto('/console');
  const guest = await (await browser.newContext()).newPage();
  await guest.goto('/api/v1/menu');
  const name = `Tarde ${randomUUID().slice(0, 6)}`;
  const id = await placeGuestOrder(guest, name);
  const card = staff.getByRole('region', { name: 'Nuevos' }).getByRole('article').filter({ hasText: name });
  await expect(card).toBeVisible({ timeout: 5000 });
  await expect(card.getByText('Retrasado')).toHaveCount(0);

  await ageOrder(id, 11);

  await expect(card.getByText('Retrasado')).toBeVisible({ timeout: 60_000 });
});
