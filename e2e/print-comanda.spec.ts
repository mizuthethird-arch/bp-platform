import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { clearTickets, printedTickets, setPrinterState } from './helpers/printer-sim.ts';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';
const NOTE = 'sin sal';

interface Answer {
  status: number;
  body: Record<string, any>;
}

interface Zone {
  id?: string;
  name: string;
  tables: { id?: string; label: string; seats: number | null; is_active: boolean }[];
}

interface SentOrder {
  id: string;
  number: string;
  lineId: string;
  dish: string;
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

async function signedIn(browser: Browser, email: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/api/v1/menu');
  const login = await api(page, 'POST', '/staff/auth/login', { email, password: PASSWORD, remember_device: false });
  expect(login.status).toBe(200);
  return page;
}

/** Runs with a real table in use, adding one when the floor has none, and leaves the floor as it was. */
async function withTable(browser: Browser, run: (table: { id: string; label: string }) => Promise<void>): Promise<void> {
  const owner = await signedIn(browser, 'encargado@example.com');
  const before = (await api(owner, 'GET', '/tables')).body['zones'] as Zone[];
  const activeIn = (zones: Zone[]) => zones.flatMap((zone) => zone.tables).find((table) => table.is_active);
  const existing = activeIn(before);
  if (existing) return run({ id: String(existing.id), label: existing.label });
  const label = `P${randomUUID().slice(0, 4)}`;
  const added = { name: `Comanda ${label}`, tables: [{ label, seats: 4, is_active: true }] };
  const saved = await api(owner, 'PUT', '/tables', { zones: [...before, added] });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  try {
    await run({ id: String(activeIn(saved.body['zones'] as Zone[])?.id), label });
  } finally {
    expect((await api(owner, 'PUT', '/tables', { zones: before })).status).toBe(200);
  }
}

/** Opens a ticket with one line and sends it to the kitchen. */
async function sendOrder(floor: Page, ticket: object): Promise<SentOrder> {
  const menu = await api(floor, 'GET', '/menu');
  const dishes = (menu.body['categories'] as { items: { is_available: boolean; variants: { id: string }[] }[] }[]).flatMap(
    (category) => category.items,
  );
  const variant = dishes.find((dish) => dish.is_available && dish.variants.length > 0)?.variants[0]?.id;
  const opened = await api(floor, 'POST', '/staff/orders', ticket);
  expect(opened.status, JSON.stringify(opened.body)).toBe(201);
  const id = String(opened.body['id']);
  const added = await api(floor, 'POST', `/orders/${id}/items`, { items: [{ variant_id: variant, qty: 2, note: NOTE }] });
  expect(added.status, JSON.stringify(added.body)).toBe(201);
  expect((await api(floor, 'POST', `/orders/${id}/send-to-kitchen`)).status).toBe(200);
  const line = added.body['lines'][0] as { id: string; name: string };
  return { id, number: String(opened.body['number']), lineId: line.id, dish: line.name };
}

/** Serves and closes the ticket, so it does not stay open for the next tests. */
async function closeOrder(floor: Page, order: SentOrder): Promise<void> {
  expect((await api(floor, 'POST', `/orders/${order.id}/items/${order.lineId}/served`)).status).toBe(200);
  expect((await api(floor, 'POST', `/orders/${order.id}/status`, { to: 'paid' })).status).toBe(200);
}

const comandaOf = async (order: SentOrder) =>
  (await printedTickets('kitchen')).find((ticket) => ticket.text.split('\n').includes(`Cuenta ${order.number}`))?.text;

const expectPrinted = (order: SentOrder, timeout: number) =>
  expect.poll(() => comandaOf(order), { timeout, intervals: [250] }).toBeDefined();

/** The console of the kitchen, already connected to the live events. */
async function kitchenConsole(browser: Browser): Promise<Page> {
  const kitchen = await signedIn(browser, 'cocina@example.com');
  await kitchen.goto('/console');
  await expect(kitchen.getByText('En línea')).toBeVisible();
  return kitchen;
}

test.beforeEach(async () => {
  test.setTimeout(90_000);
  await setPrinterState('kitchen', 'online');
  await clearTickets();
});
test.afterEach(() => setPrinterState('kitchen', 'online'));

test('an order for a table prints its comanda in the kitchen within 10 s', async ({ browser }) => {
  await withTable(browser, async (table) => {
    const floor = await signedIn(browser, 'sala@example.com');
    const order = await sendOrder(floor, { channel: 'table', table_id: table.id });
    await expectPrinted(order, 10_000);
    const lines = (await comandaOf(order))?.split('\n') ?? [];
    expect(lines[3]).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
    expect(lines).toEqual([
      'COCINA',
      `Mesa ${table.label}`,
      `Cuenta ${order.number}`,
      lines[3],
      '-'.repeat(32),
      `2 x ${order.dish}`,
      `  > ${NOTE}`,
      '',
      '',
      '',
      '[cut]',
    ]);
    await closeOrder(floor, order);
  });
});

for (const [state, warning] of [
  ['offline', 'Impresora de cocina sin conexión'],
  ['paper_out', 'Impresora de cocina sin papel'],
] as const) {
  test(`the kitchen is warned when its printer is ${state}, and the comanda prints once it is back`, async ({ browser }) => {
    const kitchen = await kitchenConsole(browser);
    const floor = await signedIn(browser, 'sala@example.com');
    await setPrinterState('kitchen', state);
    const order = await sendOrder(floor, { channel: 'bar' });
    await expect(kitchen.getByRole('alert').filter({ hasText: warning })).toBeVisible({ timeout: 20_000 });
    expect(await comandaOf(order)).toBeUndefined();

    await setPrinterState('kitchen', 'online');
    await expectPrinted(order, 30_000);
    await closeOrder(floor, order);
  });
}

test('nobody takes a print job without the token of a printer', async ({ page }) => {
  await page.goto('/api/v1/menu');
  const takeJob = (headers: Record<string, string>) =>
    page.evaluate(async (sent) => (await fetch('/api/v1/print-jobs/next', { headers: sent })).status, headers);
  expect(await takeJob({})).toBe(401);
  expect(await takeJob({ authorization: `Bearer ${'a'.repeat(43)}` })).toBe(401);
});
