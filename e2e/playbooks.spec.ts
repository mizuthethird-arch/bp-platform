import { appendFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';
import { openConsole } from './helpers/console.ts';
import { cutNetwork, startContainer, stopContainer } from './helpers/docker.ts';
import { latestMailTo } from './helpers/mailpit.ts';
import { keepBarOpen } from './helpers/open-all-day.ts';
import { clearTickets, printedTickets, setPrinterState } from './helpers/printer-sim.ts';

test.describe.configure({ mode: 'serial' });
test.afterEach(closeContexts);
keepBarOpen();

const LOGIN = { email: 'encargado@example.com', password: 'Str0ng!Pass#1', remember_device: false };

interface Answer {
  status: number;
  body: Record<string, any>;
}

/** Calls the API from the page with its cookies, the CSRF token and a fresh Idempotency-Key. */
function api(page: Page, method: string, path: string, body?: object): Promise<Answer> {
  return page.evaluate(
    async ([verb, url, json, key]) => {
      const csrf = () => document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      if (csrf() === '') await fetch('/api/v1/staff/auth/csrf');
      const headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf(), 'Idempotency-Key': key };
      const response = await fetch(`/api/v1${url}`, { method: verb, cache: 'no-store', headers, body: json || null });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    [method, path, body ? JSON.stringify(body) : '', randomUUID()] as const,
  );
}

async function guest(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/api/v1/menu');
  return page;
}

async function owner(browser: Browser): Promise<Page> {
  const page = await guest(browser);
  expect((await api(page, 'POST', '/staff/auth/login', LOGIN)).status).toBe(200);
  return page;
}

async function variantId(page: Page): Promise<string> {
  const { body } = await api(page, 'GET', '/menu');
  const dishes = (body['categories'] as { items: { is_available: boolean; variants: { id: string }[] }[] }[]).flatMap(({ items }) => items);
  return String(dishes.find((dish) => dish.is_available && dish.variants.length > 0)?.variants[0]?.id);
}

async function placeOrder(page: Page, extra: object = {}): Promise<{ id: string; number: string }> {
  const items = [{ variant_id: await variantId(page), qty: 1 }];
  const placed = await api(page, 'POST', '/orders', { items, pickup: 'asap', customer_name: 'Simulacro', ...extra });
  expect(placed.status, JSON.stringify(placed.body)).toBe(201);
  return { id: String(placed.body['id']), number: String(placed.body['number']) };
}

const isTaken = (staff: Page, id: string) =>
  expect.poll(async () => (await api(staff, 'GET', `/orders/${id}`)).body['status'], { timeout: 20_000 }).toBe('new');

/** Runs the check, which waits, and writes how many seconds it took after the part was back. */
async function timed(drill: string, check: () => Promise<unknown>): Promise<void> {
  const start = Date.now();
  await check();
  const line = `| ${drill} | ${Math.round((Date.now() - start) / 1000)} s |\n`;
  appendFileSync('e2e/artifacts/playbooks.md', line);
  console.log(line);
}

test.beforeEach(() => test.setTimeout(240_000));

test('the console loses the network: the order that came meanwhile appears when it is back', async ({ browser }) => {
  const staff = await owner(browser);
  const customer = await guest(browser);
  await openConsole(staff);
  await staff.context().setOffline(true);
  await expect(staff.getByText(/Sin conexión desde las/)).toBeVisible();
  const order = await placeOrder(customer);
  await staff.context().setOffline(false);
  await timed('Console offline', () => expect(staff.getByText(`#${order.number}`, { exact: true }).first()).toBeVisible({ timeout: 60_000 }));
});

test('the printer is off: the order is taken and its comanda prints when the printer is back', async ({ browser }) => {
  const staff = await owner(browser);
  await setPrinterState('kitchen', 'online');
  await clearTickets();
  await setPrinterState('kitchen', 'offline');
  let number = '';
  try {
    const ticket = await api(staff, 'POST', '/staff/orders', { channel: 'bar' });
    expect(ticket.status).toBe(201);
    number = String(ticket.body['number']);
    const id = String(ticket.body['id']);
    expect((await api(staff, 'POST', `/orders/${id}/items`, { items: [{ variant_id: await variantId(staff), qty: 1 }] })).status).toBe(201);
    expect((await api(staff, 'POST', `/orders/${id}/send-to-kitchen`)).status).toBe(200);
    await staff.waitForTimeout(10_000);
    expect(await printedTickets('kitchen')).toEqual([]);
  } finally {
    await setPrinterState('kitchen', 'online');
  }
  await timed('Printer off', () =>
    expect.poll(async () => (await printedTickets('kitchen')).some(({ text }) => text.includes(`Cuenta ${number}`)), { timeout: 90_000 }).toBe(true),
  );
});

test('the payments provider is down: orders to pay at the bar go on, and the page to pay opens when it is back', async ({ browser }) => {
  const staff = await owner(browser);
  const customer = await guest(browser);
  const intent = async (id: string) => (await api(customer, 'POST', `/orders/${id}/payment-intent`)).status;
  await stopContainer('bp-platform-payments-sim-1');
  let online = { id: '', number: '' };
  try {
    online = await placeOrder(customer, { payment_mode: 'online' });
    await isTaken(staff, (await placeOrder(customer)).id);
    expect(await intent(online.id)).not.toBe(200);
  } finally {
    await startContainer('bp-platform-payments-sim-1');
  }
  await timed('Payments provider down', () => expect.poll(() => intent(online.id), { timeout: 120_000 }).toBe(200));
});

test('mail is down: the order goes on, and its mail leaves when mail is back', async ({ browser }) => {
  const staff = await owner(browser);
  const customer = await guest(browser);
  const email = `simulacro-${randomUUID().slice(0, 8)}@example.com`;
  const order = await placeOrder(customer, { customer_email: email });
  await isTaken(staff, order.id);
  await stopContainer('bp-platform-mailpit-1');
  try {
    for (const to of ['preparing', 'ready']) expect((await api(staff, 'POST', `/orders/${order.id}/status`, { to })).status).toBe(200);
    await staff.waitForTimeout(10_000);
  } finally {
    await startContainer('bp-platform-mailpit-1');
  }
  await timed('Mail down', () => expect.poll(() => latestMailTo(email, 1_000).catch(() => ''), { timeout: 180_000 }).toContain(order.number));
});

test('a service stops again and again: only its part is missing, and it works after the last start', async ({ browser }) => {
  const staff = await owner(browser);
  const customer = await guest(browser);
  const promotions = async () => (await api(staff, 'GET', '/promotions')).status;
  expect(await promotions()).toBe(200);
  for (let round = 0; round < 3; round += 1) {
    await stopContainer('bp-platform-growth-1');
    expect(await promotions()).toBeGreaterThanOrEqual(500);
    await isTaken(staff, (await placeOrder(customer)).id);
    await startContainer('bp-platform-growth-1');
  }
  await timed('Service that keeps stopping', () => expect.poll(promotions, { timeout: 120_000 }).toBe(200));
});

test('a wifi that drops takes no tap from the console', async ({ browser }) => {
  const staff = await owner(browser);
  const order = await placeOrder(await guest(browser));
  await openConsole(staff);
  const start = staff.getByRole('button', { name: `Empezar a preparar #${order.number}`, exact: true });
  await expect(start).toBeVisible();
  const restore = await cutNetwork();
  try {
    await start.click();
    await expect(staff.getByText('Pendiente de enviar · 1')).toBeVisible({ timeout: 15_000 });
  } finally {
    await restore();
  }
  await timed('Taps kept without wifi', () => expect(staff.getByText('1 cambio enviado · 0 conflictos')).toBeVisible({ timeout: 40_000 }));
});
