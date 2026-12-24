import { createHmac, randomInt, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';
import { clearMailbox, latestMailTo } from './helpers/mailpit.ts';
import { notificationStatus } from './helpers/notify-db.ts';
import { keepBarOpen } from './helpers/open-all-day.ts';
import { signInSharedCustomer } from './helpers/shared-customer.ts';
import { ensureOpenShift } from './helpers/shift.ts';
import { clearRequests, requestsReceived } from './helpers/wiremock.ts';

test.afterEach(closeContexts);
test.beforeEach(() => test.setTimeout(150_000));
keepBarOpen();

const PASSWORD = 'Str0ng!Pass#1';
const GLOVO_KEY = 'glovo-key-of-the-test-stack';
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const SLOW = { timeout: 60_000 };

const secret = (name: string) => readFileSync(`secrets/${name}.txt`, 'utf8').trim();
const hmac = (key: string, text: string) => createHmac('sha256', key).update(text).digest('hex');
const newPhone = () => `6${randomInt(10_000_000, 99_999_999)}`;

interface Answer {
  status: number;
  body: Record<string, any>;
}

/** Calls the API from the page with its cookies, the CSRF token and a fresh Idempotency-Key. */
function api(page: Page, method: string, path: string, body?: object, extra: Record<string, string> = {}): Promise<Answer> {
  return page.evaluate(
    async ([verb, url, json, more]) => {
      const csrf = () => document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      if (csrf() === '') await fetch('/api/v1/staff/auth/csrf');
      const response = await fetch(`/api/v1${url}`, {
        method: verb,
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrf(),
          'Idempotency-Key': crypto.randomUUID(),
          ...JSON.parse(more),
        },
        body: json || null,
      });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    [method, path, body ? JSON.stringify(body) : '', JSON.stringify(extra)] as const,
  );
}

/** Calls a webhook as a provider does: the exact body, its signature and no cookies. */
function callWebhook(page: Page, path: string, body: string, headers: Record<string, string>): Promise<number> {
  return page.evaluate(
    async ([url, text, json]) =>
      (await fetch(url, { method: 'POST', credentials: 'omit', headers: JSON.parse(json), body: text })).status,
    [path, body, JSON.stringify({ 'Content-Type': 'application/json', ...headers })] as const,
  );
}

async function visitor(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await page.goto('/api/v1/menu');
  return page;
}

async function owner(browser: Browser): Promise<Page> {
  const page = await visitor(browser);
  const login = { email: 'encargado@example.com', password: PASSWORD, remember_device: false };
  expect((await api(page, 'POST', '/staff/auth/login', login)).status).toBe(200);
  await ensureOpenShift(page);
  return page;
}

/** The first dish that sells without choosing anything, with its variant. */
async function simpleDish(page: Page): Promise<{ id: string; variantId: string }> {
  const menu = await api(page, 'GET', '/menu');
  const items = menu.body.categories.flatMap((category: { items: object[] }) => category.items);
  const dish = items.find((item: any) => item.is_available && item.variants.length > 0);
  return { id: dish.id, variantId: dish.variants[0].id };
}

async function order(page: Page, contact: object = {}): Promise<{ id: string; number: string; token: string }> {
  const { variantId } = await simpleDish(page);
  const placed = await api(page, 'POST', '/orders', {
    items: [{ variant_id: variantId, qty: 1 }],
    pickup: 'asap',
    customer_name: 'Canles',
    ...contact,
  });
  expect(placed.status, JSON.stringify(placed.body)).toBe(201);
  return { id: placed.body.id, number: String(placed.body.number), token: placed.body.tracking_token };
}

const move = async (page: Page, id: string, to: string) =>
  expect((await api(page, 'POST', `/orders/${id}/status`, { to })).status).toBe(200);

const connectGlovo = async (page: Page) => {
  const input = { store_id: 'praza-1', key: GLOVO_KEY, commission_pct: 30, markup_pct: 10 };
  expect(await api(page, 'PUT', '/channels/glovo', input)).toMatchObject({ status: 200, body: { status: 'connected' } });
  expect((await api(page, 'POST', '/channels/glovo/pause', { paused: false })).status).toBe(200);
};

test('a signed Glovo order reaches the console once, and a dish that runs out reaches Glovo', async ({ browser }) => {
  const staff = await owner(browser);
  const glovo = await visitor(browser);
  await connectGlovo(staff);
  const dish = await simpleDish(staff);
  const externalId = `GLV-${Date.now()}`;
  const body = JSON.stringify({
    order_id: externalId,
    store_id: 'praza-1',
    customer: { name: 'Uxía' },
    products: [{ id: dish.variantId, name: 'Prato', quantity: 2, price: 1250 }],
  });
  const send = (key: string, secondsAgo = 0) => {
    const time = Math.floor(Date.now() / 1000) - secondsAgo;
    return callWebhook(glovo, '/api/v1/webhooks/aggregators/glovo', body, {
      'X-Glovo-Signature': `t=${time},v1=${hmac(key, `${time}.${body}`)}`,
    });
  };

  expect(await send('another-key-of-someone')).toBe(401);
  expect(await send(GLOVO_KEY, 600)).toBe(401);
  await clearRequests();
  expect(await send(GLOVO_KEY)).toBe(200);
  expect(await send(GLOVO_KEY)).toBe(200);

  const received = async () =>
    (await api(staff, 'GET', '/external-orders')).body.items.filter(
      (item: { external_order_id: string }) => item.external_order_id === externalId,
    );
  await expect.poll(async () => (await received())[0]?.status, SLOW).toBe('accepted');
  const [external, ...repeated] = await received();
  expect(repeated).toEqual([]);
  expect(external).toMatchObject({ provider: 'glovo', total_cents: 2500 });
  expect((await api(staff, 'GET', `/orders/${external.order_id}`)).body).toMatchObject({ channel: 'glovo' });

  const sentToGlovo = async (part: string) => (await requestsReceived('aggregators')).filter(({ url }) => url.includes(part));
  await expect.poll(async () => (await sentToGlovo(`/orders/${externalId}/status`)).length, SLOW).toBeGreaterThan(0);

  expect((await api(staff, 'POST', '/channels/glovo/menu-sync')).body.sent).toBeGreaterThan(0);
  const toggle = (isAvailable: boolean) =>
    api(staff, 'PATCH', `/products/${dish.id}/availability`, { is_available: isAvailable });
  expect((await toggle(false)).status).toBe(200);
  try {
    await expect
      .poll(async () => (await sentToGlovo(`/menu/items/${dish.variantId}`)).at(-1)?.body, { timeout: 30_000 })
      .toContain('false');
  } finally {
    expect((await toggle(true)).status).toBe(200);
  }

  await staff.goto('/canales');
  await expect(staff.getByRole('region', { name: 'Glovo' }).getByText('Conectado')).toBeVisible();
  await expect(staff.getByRole('cell', { name: externalId })).toBeVisible();
});

test('a WhatsApp message is linked to the order, and "listo" goes back on WhatsApp until BAJA', async ({ browser }) => {
  const staff = await owner(browser);
  const guest = await visitor(browser);
  const phone = newPhone();
  const write = (text: string, key = secret('whatsapp_app_secret')) => {
    const message = {
      id: `wamid.${randomUUID()}`,
      from: `34${phone}`,
      timestamp: String(Math.floor(Date.now() / 1000)),
      type: 'text',
      text: { body: text },
    };
    const body = JSON.stringify({ entry: [{ changes: [{ value: { messages: [message] } }] }] });
    return callWebhook(guest, '/api/v1/webhooks/whatsapp', body, { 'X-Hub-Signature-256': `sha256=${hmac(key, body)}` });
  };
  const sentHere = async () =>
    (await requestsReceived('sms-whatsapp')).filter(({ body }) => body.includes(phone));

  expect(await write('Ola', 'another-secret')).toBe(401);
  await clearRequests();
  expect(await write('Ola, vou pedir')).toBe(200);
  const first = await order(guest, { customer_phone: phone });
  const thread = async () =>
    (await api(staff, 'GET', '/whatsapp/threads')).body.items.find(
      (item: { last_message: string; phone_hint: string }) =>
        item.last_message === 'Ola, vou pedir' && item.phone_hint === phone.slice(-2),
    );
  await expect.poll(async () => (await thread())?.order_id, SLOW).toBe(first.id);
  await expect.poll(async () => (await sentHere())[0]?.body, SLOW).toContain(`pedido ${first.number} confirmado`);

  await move(staff, first.id, 'preparing');
  await move(staff, first.id, 'ready');
  await expect.poll(async () => (await sentHere()).at(-1)?.body, SLOW).toContain(`pedido ${first.number} está listo`);
  expect((await sentHere()).every(({ url }) => url.includes('/whatsapp/'))).toBe(true);

  expect(await write('BAJA')).toBe(200);
  await clearRequests();
  const second = await order(guest, { customer_phone: phone });
  await move(staff, second.id, 'preparing');
  await move(staff, second.id, 'ready');
  await expect.poll(async () => (await sentHere()).length, SLOW).toBe(1);
  expect((await sentHere())[0]?.url).toContain('/twilio/');
});

test('an order without push gets an SMS when it is ready, and the signed receipt marks it as delivered', async ({ browser }) => {
  const staff = await owner(browser);
  const guest = await visitor(browser);
  const phone = newPhone();
  await clearRequests();
  const placed = await order(guest, { customer_phone: phone });
  await move(staff, placed.id, 'preparing');
  await move(staff, placed.id, 'ready');

  const sms = async () => (await requestsReceived('sms-whatsapp')).filter(({ body }) => body.includes(phone));
  await expect.poll(async () => (await sms()).length, SLOW).toBe(1);
  const form = new URLSearchParams((await sms())[0]?.body);
  expect(form.get('Body')).toContain(placed.number);
  const address = new URL(String(form.get('StatusCallback')));
  const id = String(address.searchParams.get('n'));
  await expect.poll(() => notificationStatus(id), SLOW).toBe('sent');

  const receipt = { MessageSid: 'SM00000000000000000000000000000000', MessageStatus: 'delivered' };
  const signed = address.href + Object.entries(receipt).flat().join('');
  const signature = createHmac('sha1', secret('sms_auth_token')).update(signed).digest('base64');
  const send = (value: string) =>
    callWebhook(guest, `/api/v1/webhooks/sms/twilio${address.search}`, new URLSearchParams(receipt).toString(), {
      'Content-Type': 'application/x-www-form-urlencoded',
      'X-Twilio-Signature': value,
    });
  expect(await send('bad')).toBe(401);
  expect(await notificationStatus(id)).toBe('sent');
  expect(await send(signature)).toBe(200);
  expect(await notificationStatus(id)).toBe('delivered');
});

test('an API key reads the orders until it is revoked, and a webhook gets the new order signed', async ({ browser }) => {
  const staff = await owner(browser);
  const outsider = await visitor(browser);
  const created = await api(staff, 'POST', '/api-keys', { name: 'Xestoría', scopes: ['orders.read'], expires_in_days: 30 });
  expect(created.status).toBe(201);
  const read = () => api(outsider, 'GET', '/public/orders', undefined, { 'X-Api-Key': created.body.secret });

  const refused = await api(staff, 'POST', '/webhook-subscriptions', { url: 'https://127.0.0.1/hook', events: ['order.*'] });
  expect(refused).toMatchObject({ status: 422, body: { error: { code: 'url_not_allowed' } } });
  const url = 'http://wiremock:8080/aggregators/webhook-receiver';
  const webhook = await api(staff, 'POST', '/webhook-subscriptions', { url, events: ['order.*'] });
  expect(webhook.status).toBe(201);
  await clearRequests();
  const placed = await order(outsider, { customer_phone: newPhone() });

  const listed = await read();
  expect(listed.status).toBe(200);
  const mine = listed.body.items.find((item: { id: string }) => item.id === placed.id);
  expect(mine).toMatchObject({ number: placed.number, status: 'new' });
  expect(JSON.stringify(mine)).not.toContain('Canles');

  const delivered = async () =>
    (await requestsReceived('aggregators')).find(
      ({ url: path, body }) => path.endsWith('/webhook-receiver') && body.includes('order.created') && body.includes(placed.id),
    );
  await expect.poll(async () => (await delivered())?.method, SLOW).toBe('POST');
  const sent = (await delivered())!;
  const header = Object.entries(sent.headers).find(([name]) => name.toLowerCase() === 'x-barpraza-signature')?.[1] ?? '';
  const time = /t=(\d+)/.exec(header)?.[1];
  expect(header).toBe(`t=${time},v1=${hmac(webhook.body.secret, `${time}.${sent.body}`)}`);
  expect((await api(staff, 'PATCH', `/webhook-subscriptions/${webhook.body.subscription.id}`, { active: false })).status).toBe(200);

  expect((await api(staff, 'POST', `/api-keys/${created.body.api_key.id}/revoke`)).status).toBe(204);
  expect((await read()).status).toBe(401);
  expect((await api(outsider, 'GET', '/api-keys')).status).toBe(401);
});

test('a closure in the panel reaches Google Business', async ({ browser }) => {
  const staff = await owner(browser);
  await clearRequests();
  const day = new Date(Date.now() + 200 * 86_400_000).toISOString().slice(0, 10);
  const closure = await api(staff, 'POST', '/venue/closures', { date: day, closed_all_day: true, note: 'Festa' });
  expect(closure.status, JSON.stringify(closure.body)).toBeLessThan(300);
  const [year, month, date] = day.split('-').map(Number);
  await expect
    .poll(async () => {
      const last = (await requestsReceived('google-business')).at(-1);
      return last?.method === 'PATCH' ? JSON.parse(last.body).specialHours.specialHourPeriods : [];
    }, SLOW)
    .toContainEqual(expect.objectContaining({ closed: true, startDate: { year, month, day: date } }));
  expect((await api(staff, 'GET', '/integrations/google-business')).body.status).toBe('synced');
  await api(staff, 'DELETE', `/venue/closures/${closure.body.id}`);
});

test('five stars from a customer who accepts messages send one mail with the Google link', async ({ browser }) => {
  const staff = await owner(browser);
  const page = await visitor(browser);
  const email = `resena-${randomUUID().slice(0, 8)}@example.com`;
  await signInSharedCustomer((method, path, body) => api(page, method, path, body));
  const consent = { kind: 'marketing', granted: true, policy_version: '2026-12', source: 'pwa' };
  expect((await api(page, 'POST', '/me/consents', consent)).status).toBe(201);

  const placed = await order(page, { customer_email: email });
  for (const to of ['preparing', 'ready', 'collected']) await move(staff, placed.id, to);
  await expect.poll(() => latestMailTo(email, 60_000), { timeout: 60_000 }).toContain('listo');
  await clearMailbox();
  const rate = () => api(page, 'POST', `/orders/${placed.id}/feedback`, { rating: 5 }, { 'X-Tracking-Token': placed.token });
  await expect.poll(async () => (await rate()).status, { intervals: [3000], timeout: 15_000 }).toBe(201);

  await expect.poll(() => latestMailTo(email, 60_000), { timeout: 60_000 }).toContain('google');
  const rated = (await api(staff, 'GET', '/feedback')).body.items.find((item: { order_id: string }) => item.order_id === placed.id);
  await expect
    .poll(async () => (await api(staff, 'GET', '/feedback')).body.items.find((item: { id: string }) => item.id === rated.id)?.review_request, SLOW)
    .toBe('sent');
  const again = await api(staff, 'POST', '/review-requests/send', { feedback_id: rated.id });
  expect(again).toMatchObject({ status: 409, body: { error: { code: 'already_requested' } } });
});

test('a scheduled post reaches Instagram at its time', async ({ browser }) => {
  const staff = await owner(browser);
  await staff.goto('/console');
  const ticket = await api(staff, 'POST', '/media/uploads', { content_type: 'image/png', bytes: 70 });
  const uploaded = await staff.evaluate(
    async ([target, data]) => {
      const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
      return (await fetch(target, { method: 'PUT', headers: { 'Content-Type': 'image/png' }, body: bytes })).status;
    },
    [ticket.body.upload_url, PNG] as const,
  );
  expect(uploaded).toBe(200);
  expect((await api(staff, 'POST', `/media/uploads/${ticket.body.media_id}/confirm`)).status).toBe(200);
  await clearRequests();

  const caption = `Prato do día ${Date.now()}`;
  const at = new Date(Date.now() + 5000).toISOString();
  const post = await api(staff, 'POST', '/social/posts', { caption, image_id: ticket.body.media_id, scheduled_at: at });
  expect(post).toMatchObject({ status: 201, body: { status: 'scheduled' } });
  expect(await requestsReceived('instagram')).toEqual([]);
  const status = async () =>
    (await api(staff, 'GET', '/social/posts')).body.items.find((item: { id: string }) => item.id === post.body.id)?.status;
  await expect.poll(status, { timeout: 100_000 }).toBe('published');
  const [picture, publish] = await requestsReceived('instagram');
  expect(picture?.body).toContain(caption);
  expect(publish?.url).toContain('media_publish');
});
