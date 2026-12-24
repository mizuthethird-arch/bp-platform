import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';
import { runJob } from './helpers/jobs.ts';
import { clearMailbox, latestMailTo } from './helpers/mailpit.ts';
import { addPastSale } from './helpers/sales.ts';
import { clearRequests, requestsReceived } from './helpers/wiremock.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';
const OWNER = 'encargado@example.com';
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

interface Answer {
  status: number;
  body: Record<string, any>;
}

/** Calls the API with the page's session, as the panel does. */
function api(page: Page, method: string, path: string, body?: object, key = ''): Promise<Answer> {
  return page.evaluate(
    async ([verb, url, json, idempotencyKey]) => {
      const csrf = document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf };
      if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
      const response = await fetch(`/api/v1${url}`, { method: verb, cache: 'no-store', headers, body: json || null });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    [method, path, body ? JSON.stringify(body) : '', key] as const,
  );
}

async function signedIn(browser: Browser, email: string): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await page.goto('/api/v1/menu');
  await page.evaluate(() => fetch('/api/v1/staff/auth/csrf'));
  expect((await api(page, 'POST', '/staff/auth/login', { email, password: PASSWORD })).status).toBe(200);
  return page;
}

/** Creates a supplier and one of its stock items, named for this run. */
async function newSupply(page: Page, name: string, email: string, unit = 'g') {
  const supplier = await api(page, 'POST', '/suppliers', { name: `Lonja ${name}`, email, phone: '+34 600 111 222' });
  expect(supplier.status).toBe(201);
  const item = await api(page, 'POST', '/stock/items', {
    name,
    unit,
    min_level_milli: 3_000_000,
    supplier_id: supplier.body.id,
  });
  expect(item.status).toBe(201);
  return { supplierId: String(supplier.body.id), itemId: String(item.body.id) };
}

/** The last dish of the carta, which the other specs leave alone, with its admin detail. */
async function lastDish(page: Page): Promise<Record<string, any>> {
  const carta = await api(page, 'GET', '/admin/products');
  return (await api(page, 'GET', `/admin/products/${carta.body.items.at(-1).id}`)).body;
}

const onHand = async (page: Page, itemId: string): Promise<number> => {
  const stock = await api(page, 'GET', '/stock');
  return stock.body.items.find((item: { id: string }) => item.id === itemId).on_hand_milli;
};

/** A Madrid business day, counted from the one of now. The night until the 02:00 close belongs to the day before. */
const businessDay = (offset: number) =>
  new Date(Date.now() - 2 * 3_600_000 + offset * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });

test('the nightly forecast uses the weather and the match, and drafts the match in the agenda once', async ({ browser }) => {
  const page = await signedIn(browser, OWNER);
  const followed = await api(page, 'PUT', '/fixture-feeds', { teams: ['Celta'] });
  expect(followed).toMatchObject({ status: 200, body: { teams: ['Celta'] } });
  const variantId = randomUUID();
  await addPastSale({ orderId: randomUUID(), day: businessDay(-6), variantId, name: 'Pulpo da previsión', qty: 100 });

  expect(await runJob('intel', 'weather-sync')).toMatchObject({ status: 'ok' });
  expect(await runJob('intel', 'forecast')).toMatchObject({ day: businessDay(1), weather_used: true, fixtures: 'ok' });

  const reported = async () => (await api(page, 'GET', '/reports/forecast')).body;
  const portions = async () =>
    (await reported()).items.find((item: { variant_id: string }) => item.variant_id === variantId);
  await expect.poll(portions, { timeout: 15_000 }).toBeTruthy();
  const forecast = await reported();
  expect(forecast).toMatchObject({ day: businessDay(1), matches: ['Celta - Deportivo'] });
  const wet = forecast.weather.rain_probability >= 60;
  expect(await portions()).toMatchObject({ name: 'Pulpo da previsión', qty: wet ? 111 : 130 });

  const week = await api(page, 'GET', '/forecast');
  expect(week).toMatchObject({ status: 200, body: { day: businessDay(1) } });
  expect(week.body.week).toHaveLength(7);
  const dish = week.body.items.find((item: { variant_id: string }) => item.variant_id === variantId);
  expect(dish.high_qty).toBeGreaterThanOrEqual(dish.qty);

  const drafts = async () =>
    (await api(page, 'GET', '/content/events')).body.items.filter(
      (event: { title: string; status: string }) => event.title === 'Celta - Deportivo' && event.status === 'draft',
    ).length;
  const before = await drafts();
  expect(before).toBeGreaterThan(0);
  expect(await runJob('intel', 'forecast')).toMatchObject({ matches: 0 });
  expect(await drafts()).toBe(before);
});

test('a translation draft reaches the carta only after the owner accepts it', async ({ browser }) => {
  const page = await signedIn(browser, OWNER);
  const dish = await lastDish(page);
  const description = dish.description ?? 'Receta da casa';
  expect((await api(page, 'PATCH', `/products/${dish.id}`, { description })).status).toBe(200);

  const draft = await api(page, 'POST', '/ai/drafts', { kind: 'translation', product_id: dish.id, locale: 'gl' });
  expect(draft.status).toBe(201);
  expect(draft.body).toMatchObject({ status: 'draft', locale: 'gl', source_text: description });
  const untouched = await lastDish(page);
  expect(untouched.translations.gl?.description).toBe(dish.translations.gl?.description);

  const text = `Tradución aceptada ${Date.now()}`;
  const accepted = await api(page, 'POST', `/ai/drafts/${draft.body.id}/accept`, { text });
  expect(accepted).toMatchObject({ status: 200, body: { status: 'accepted', text } });
  expect((await lastDish(page)).translations.gl.description).toBe(text);
  expect((await api(page, 'POST', `/ai/drafts/${draft.body.id}/accept`, { text })).status).toBe(409);

  const other = await api(page, 'POST', '/ai/drafts', { kind: 'caption', product_id: dish.id, tone: 'formal' });
  const rejected = await api(page, 'POST', `/ai/drafts/${other.body.id}/reject`, { reason: 'muy largo' });
  expect(rejected).toMatchObject({ status: 200, body: { status: 'rejected', reject_reason: 'muy largo' } });
  const history = (await api(page, 'GET', '/ai/drafts')).body.items;
  const statusOf = (id: string) => history.find((row: { id: string }) => row.id === id).status;
  expect([statusOf(draft.body.id), statusOf(other.body.id)]).toEqual(['accepted', 'rejected']);
});

test('a new supplier price changes the margin of the dish, and a dish without a recipe has no margin', async ({ browser }) => {
  const page = await signedIn(browser, OWNER);
  const { itemId } = await newSupply(page, `Rape ${Date.now()}`, 'marxes@example.test');
  const dish = await lastDish(page);
  const variantId = String(dish.variants[0].id);
  const marginOf = async () => {
    const report = await api(page, 'GET', `/reports/margins?from=${businessDay(-6)}&to=${businessDay(0)}`);
    return report.body.items.find((row: { variant_id: string }) => row.variant_id === variantId);
  };
  const lines = [{ variant_id: variantId, stock_item_id: itemId, quantity_milli: 200_000 }];
  expect((await api(page, 'PUT', `/products/${dish.id}/recipe`, { product_name: dish.name, lines })).status).toBe(200);

  const price = (cents: number) =>
    api(page, 'PUT', `/supplier-prices/${itemId}`, { price_cents: cents, pack_quantity_milli: 1_000_000 });
  expect((await price(1_000)).status).toBe(200);
  await expect.poll(async () => (await marginOf())?.cost_cents, { timeout: 15_000 }).toBe(200);
  const first = await marginOf();
  expect((await price(1_500)).status).toBe(200);
  await expect.poll(async () => (await marginOf())?.cost_cents, { timeout: 15_000 }).toBe(300);
  expect((await marginOf()).margin_cents).toBe(first.margin_cents - 100);

  expect((await api(page, 'PUT', `/products/${dish.id}/recipe`, { product_name: dish.name, lines: [] })).status).toBe(200);
  expect(await runJob('procurement', 'cost-refresh')).toMatchObject({ job: 'cost-refresh' });
  await expect.poll(async () => (await marginOf())?.cost_cents, { timeout: 15_000 }).toBeNull();
  expect((await marginOf()).margin_cents).toBeNull();
});

test('a purchase order goes to the supplier and each receipt raises the stock', async ({ browser }) => {
  const page = await signedIn(browser, OWNER);
  const run = Date.now();
  const mail = `lonxa-${run}@example.test`;
  const { supplierId, itemId } = await newSupply(page, `Mexillón ${run}`, mail);
  const list = await api(page, 'GET', '/shopping-list');
  const wanted = list.body.lines.find((line: { stock_item_id: string }) => line.stock_item_id === itemId);
  expect(wanted.supplier_id).toBe(supplierId);

  const input = { supplier_id: supplierId, lines: [{ stock_item_id: itemId, quantity_milli: wanted.quantity_milli }] };
  const key = randomUUID();
  const created = await api(page, 'POST', '/purchase-orders', input, key);
  expect(created.status).toBe(201);
  expect((await api(page, 'POST', '/purchase-orders', input, key)).body.id).toBe(created.body.id);
  const order = `/purchase-orders/${created.body.id}`;
  const lineId = created.body.lines[0].id;
  const receive = (quantity: number, extra = {}, receipt = randomUUID()) =>
    api(page, 'POST', `${order}/receive`, { lines: [{ line_id: lineId, quantity_milli: quantity, ...extra }] }, receipt);
  expect((await receive(1_000_000)).status).toBe(409);

  await clearMailbox();
  await clearRequests();
  expect((await api(page, 'POST', `${order}/send`, { channel: 'email' })).body.status).toBe('sent');
  expect(await latestMailTo(mail)).toContain(`Mexillón ${run}: 3 kg`);
  expect((await api(page, 'POST', `${order}/send`, { channel: 'whatsapp' })).body.sent_channel).toBe('whatsapp');
  const [message] = await requestsReceived('sms-whatsapp');
  expect(message?.body).toContain('34600111222');
  expect(message?.body).toContain(`Mexillón ${run}`);

  const receipt = randomUUID();
  expect((await receive(1_000_000, {}, receipt)).body.status).toBe('partially_received');
  expect((await receive(1_000_000, {}, receipt)).body.lines[0].received_milli).toBe(1_000_000);
  await expect.poll(() => onHand(page, itemId), { timeout: 15_000 }).toBe(1_000_000);
  const rest = await receive(2_500_000, { price_cents: 900 });
  expect(rest.body.status).toBe('received');
  expect(rest.body.lines[0]).toMatchObject({ received_milli: 3_500_000, over_received: true });
  await expect.poll(() => onHand(page, itemId), { timeout: 15_000 }).toBe(3_500_000);
  expect((await receive(1_000)).status).toBe(409);
});

test('an invoice photo becomes a draft, and confirming it saves the price', async ({ browser }) => {
  const page = await signedIn(browser, OWNER);
  await page.goto('/console');
  const { itemId } = await newSupply(page, `Polbo ${Date.now()}`, 'facturas@example.test');
  const ticket = await api(page, 'POST', '/supplier-invoices', { content_type: 'image/png', bytes: 70 });
  expect(ticket.status).toBe(201);
  expect(ticket.body.upload_url).toMatch(/^\/bp-invoices\//);
  const invoice = `/supplier-invoices/${ticket.body.id}`;
  expect((await api(page, 'POST', `${invoice}/read`)).status).toBe(422);
  const put = await page.evaluate(
    async ([url, data]) => {
      const body = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
      return (await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'image/png' }, body })).status;
    },
    [String(ticket.body.upload_url), PNG] as const,
  );
  expect(put).toBe(200);

  const read = await api(page, 'POST', `${invoice}/read`);
  expect(read.body).toMatchObject({ status: 'draft', ocr: 'done', supplier_name: 'Proveedor Dev SL', total_cents: 12_100 });
  expect(read.body.lines[0]).toMatchObject({ description: 'Pulpo', stock_item_id: null });
  const download = (url: string) => page.evaluate(async (target) => (await fetch(target)).status, url);
  expect(await download(read.body.file_url)).toBe(200);
  expect(await download(String(read.body.file_url).split('?')[0])).toBe(403);

  const { supplier_name, invoice_number, issue_date, total_cents, lines } = read.body;
  const { description, quantity_milli, unit_price_cents } = lines[0];
  const checked = { description, quantity_milli, unit_price_cents, stock_item_id: itemId, pack_quantity_milli: 1_000_000 };
  const body = { supplier_name, invoice_number, issue_date, total_cents, lines: [checked] };
  expect((await api(page, 'POST', `${invoice}/confirm`, body)).body.status).toBe('confirmed');
  expect((await api(page, 'POST', `${invoice}/confirm`, body)).status).toBe(409);
  expect((await api(page, 'POST', `${invoice}/reject`)).status).toBe(409);
  const prices = await api(page, 'GET', '/supplier-prices');
  const price = prices.body.items.find((row: { stock_item_id: string }) => row.stock_item_id === itemId);
  expect(price).toMatchObject({ price_cents: unit_price_cents, pack_quantity_milli: 1_000_000 });
});

test('a scanned barcode finds its item, and one with a wrong digit is refused', async ({ browser }) => {
  const page = await signedIn(browser, OWNER);
  const { itemId } = await newSupply(page, `Auga ${Date.now()}`, 'auga@example.test', 'unit');
  const barcode = '4006381333931';
  const taken = await api(page, 'POST', '/stock/lookup-barcode', { barcode });
  if (taken.status === 200) await api(page, 'PATCH', `/stock/items/${taken.body.id}`, { barcode: null });
  expect((await api(page, 'POST', '/stock/lookup-barcode', { barcode })).status).toBe(404);
  expect((await api(page, 'PATCH', `/stock/items/${itemId}`, { barcode })).status).toBe(200);
  expect((await api(page, 'POST', '/stock/lookup-barcode', { barcode })).body.id).toBe(itemId);
  expect((await api(page, 'POST', '/stock/lookup-barcode', { barcode: '4006381333932' })).status).toBe(422);
});

test('floor staff cannot see prices, orders to suppliers, invoices or drafts, and a write needs the CSRF token', async ({ browser }) => {
  const floor = await signedIn(browser, 'sala@example.com');
  for (const path of ['/supplier-prices', '/supplier-invoices', '/fixture-feeds', '/reports/forecast', '/forecast', '/ai/drafts']) {
    expect((await api(floor, 'GET', path)).status).toBe(403);
  }
  expect((await api(floor, 'POST', '/ai/drafts', { kind: 'description', product_id: randomUUID() })).status).toBe(403);

  const owner = await signedIn(browser, OWNER);
  const status = await owner.evaluate(async () => (await fetch('/api/v1/supplier-invoices', { method: 'POST' })).status);
  expect(status).toBe(403);
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto('/api/v1/menu');
  expect((await api(visitor, 'GET', '/purchase-orders')).status).toBe(401);
});
