import { randomUUID } from 'node:crypto';
import { get } from 'node:http';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { lastFreePickup } from './helpers/pickup.ts';
import { ensureOpenShift } from './helpers/shift.ts';
import { clearRequests, requestsReceived } from './helpers/wiremock.ts';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';
const OWNER = 'encargado@example.com';
const SALA = 'sala@example.com';

interface Answer {
  status: number;
  body: Record<string, any>;
}

/** Calls the API from the page with its cookies, the CSRF token and a fresh Idempotency-Key. */
function api(page: Page, method: string, path: string, body?: object, key = randomUUID()): Promise<Answer> {
  return page.evaluate(
    async ([verb, url, json, idempotency]) => {
      const csrf = () => document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      if (csrf() === '') await fetch('/api/v1/staff/auth/csrf');
      const response = await fetch(`/api/v1${url}`, {
        method: verb,
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf(), 'Idempotency-Key': idempotency },
        body: json || null,
      });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    [method, path, body ? JSON.stringify(body) : '', key] as const,
  );
}

async function guest(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/api/v1/menu');
  return page;
}

async function staff(browser: Browser, email: string): Promise<Page> {
  const page = await guest(browser);
  const login = await api(page, 'POST', '/staff/auth/login', { email, password: PASSWORD, remember_device: false });
  expect(login.status).toBe(200);
  if (email === OWNER) await ensureOpenShift(page);
  return page;
}

/** Places a guest app order, pays it in cash and walks it to collected. Returns the order id. */
async function collectedAndPaid(browser: Browser, owner: Page, sala: Page): Promise<string> {
  const customer = await guest(browser);
  const menu = await api(customer, 'GET', '/menu');
  const categories = menu.body['categories'] as { items: { is_available: boolean; variants: { id: string }[] }[] }[];
  const variant = categories.flatMap((category) => category.items).find((item) => item.is_available)?.variants[0]?.id;
  const pickup = await lastFreePickup((path) => api(customer, 'GET', path));
  const placed = await api(customer, 'POST', '/orders', {
    items: [{ variant_id: String(variant), qty: 2 }],
    pickup: String(pickup),
    customer_name: `Factura ${randomUUID().slice(0, 6)}`,
  });
  expect(placed.status).toBe(201);
  const id = String(placed.body['id']);
  const bill = (await api(sala, 'GET', `/orders/${id}/bill`)).body;
  expect((await api(sala, 'POST', `/orders/${id}/payments`, { method: 'cash', amount_cents: bill['due_cents'] })).status).toBe(201);
  for (const to of ['preparing', 'ready', 'collected']) {
    expect((await api(owner, 'POST', `/orders/${id}/status`, { to })).status).toBe(200);
  }
  return id;
}

/** Opens a signed link. In the e2e container the bucket answers on its compose name, with the Host the link was signed for. */
function downloadFrom(link: string): Promise<{ status: number; text: string }> {
  const signed = new URL(link);
  const target = new URL(signed.pathname + signed.search, process.env.S3_URL ?? signed.origin);
  return new Promise((resolve, reject) => {
    get(target, { headers: { Host: signed.host } }, (response) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode ?? 0, text: Buffer.concat(chunks).toString('latin1') }));
    }).on('error', reject);
  });
}

test.beforeEach(async ({ browser }) => {
  const owner = await staff(browser, OWNER);
  expect((await api(owner, 'DELETE', '/venue/pause')).status).toBe(200);
  await owner.context().close();
});

test('a paid, collected order gets one invoice that the AEAT mock accepts, and the owner rectifies it once', async ({ browser }) => {
  await clearRequests();
  const owner = await staff(browser, OWNER);
  const sala = await staff(browser, SALA);
  const id = await collectedAndPaid(browser, owner, sala);

  await expect.poll(async () => (await api(sala, 'POST', `/orders/${id}/invoice`, { kind: 'simplified' })).status).toBe(200);
  const invoice = (await api(sala, 'POST', `/orders/${id}/invoice`, { kind: 'simplified' })).body;
  expect(invoice).toMatchObject({ order_id: id, series: 'S', kind: 'simplified', rectifies_id: null, aeat_status: 'pending' });
  expect(invoice['base_cents'] + invoice['vat_cents']).toBe(invoice['total_cents']);
  expect(invoice['hash']).toMatch(/^[0-9A-F]{64}$/);

  const key = randomUUID();
  const first = await api(sala, 'POST', `/orders/${id}/invoice`, { kind: 'simplified' }, key);
  expect((await api(sala, 'POST', `/orders/${id}/invoice`, { kind: 'simplified' }, key)).body).toEqual(first.body);
  expect(first.body['id']).toBe(invoice['id']);

  await expect
    .poll(async () => (await api(owner, 'GET', `/invoices/${String(invoice['id'])}/record`)).body['aeat_status'], { timeout: 30_000 })
    .toBe('accepted');
  const sent = (await requestsReceived('aeat')).filter((request) => request.body.includes(`S-${String(invoice['number'])}<`));
  expect(sent.length).toBeGreaterThan(0);

  const book = await api(owner, 'GET', '/invoices?limit=5');
  expect(book.status).toBe(200);
  expect(book.body['items'].map((item: { id: string }) => item.id)).toContain(invoice['id']);

  expect((await api(sala, 'POST', `/invoices/${String(invoice['id'])}/rectify`, { reason: 'Plato devuelto' })).status).toBe(403);
  const corrective = await api(owner, 'POST', `/invoices/${String(invoice['id'])}/rectify`, { reason: 'Plato devuelto' });
  expect(corrective.status).toBe(200);
  expect(corrective.body).toMatchObject({ series: 'R', kind: 'rectifying', rectifies_id: invoice['id'], total_cents: -invoice['total_cents'] });
  expect(corrective.body['previous_hash']).not.toBeNull();
  expect((await api(owner, 'POST', `/invoices/${String(invoice['id'])}/rectify`, { reason: 'Otra vez' })).body['error']['code']).toBe('already_rectified');
  expect((await api(owner, 'POST', `/invoices/${String(corrective.body['id'])}/rectify`, { reason: 'Sobre la rectificativa' })).body['error']['code']).toBe('rectifying_invoice');
});

test('a full invoice needs the customer, and an order that is not paid or does not exist gets none', async ({ browser }) => {
  const owner = await staff(browser, OWNER);
  const sala = await staff(browser, SALA);
  const id = await collectedAndPaid(browser, owner, sala);
  await expect.poll(async () => (await api(sala, 'POST', `/orders/${id}/invoice`, { kind: 'full' })).status).toBe(422);

  const missing = await api(sala, 'POST', `/orders/${id}/invoice`, { kind: 'full' });
  expect(missing.body['error']['code']).toBe('customer_required');
  const full = await api(sala, 'POST', `/orders/${id}/invoice`, { kind: 'full', customer: { name: 'Pesca Cea SL', nif: 'B15000001' } });
  expect(full.status).toBe(200);
  expect(full.body).toMatchObject({ series: 'F', kind: 'full', customer: { name: 'Pesca Cea SL', nif: 'B15000001' } });

  expect((await api(sala, 'POST', `/orders/${randomUUID()}/invoice`, { kind: 'simplified' })).status).toBe(404);
  expect((await api(sala, 'POST', `/orders/${id}/invoice`, { kind: 'ticket' })).status).toBe(422);
});

test('the invoice book and the records are for the owner, and every route needs a session and the CSRF token', async ({ browser }) => {
  const owner = await staff(browser, OWNER);
  const sala = await staff(browser, SALA);
  const anonymous = await guest(browser);
  expect((await api(sala, 'GET', '/invoices')).status).toBe(403);
  expect((await api(sala, 'GET', `/invoices/${randomUUID()}/record`)).status).toBe(403);
  expect((await api(anonymous, 'GET', '/invoices')).status).toBe(401);
  expect((await api(anonymous, 'POST', `/orders/${randomUUID()}/invoice`, { kind: 'simplified' })).status).toBe(401);
  expect((await api(owner, 'GET', '/invoices?limit=0')).status).toBe(422);
  expect((await api(owner, 'GET', `/invoices/${randomUUID()}/record`)).status).toBe(404);
  const noCsrf = await owner.evaluate(async (orderId) => {
    const response = await fetch(`/api/v1/orders/${orderId}/invoice`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
      body: JSON.stringify({ kind: 'simplified' }),
    });
    return response.status;
  }, randomUUID());
  expect(noCsrf).toBe(403);
});

test('closing the shift lets the owner generate its Z report once, and a visitor cannot', async ({ browser }) => {
  const owner = await staff(browser, OWNER);
  const sala = await staff(browser, SALA);
  const id = await collectedAndPaid(browser, owner, sala);
  await expect.poll(async () => (await api(sala, 'POST', `/orders/${id}/invoice`, { kind: 'simplified' })).status).toBe(200);
  const invoice = (await api(sala, 'POST', `/orders/${id}/invoice`, { kind: 'simplified' })).body;

  const shift = (await api(owner, 'GET', '/shifts/current')).body['shift'];
  expect(shift.status).toBe('open');
  expect((await api(owner, 'POST', '/z-reports', { scope: 'shift', shift_id: shift.id })).body['error']['code']).toBe('period_not_closed');
  expect((await api(owner, 'POST', `/shifts/${String(shift.id)}/close`, { counted_cash_cents: shift.expected_cash_cents })).status).toBe(200);

  const closedTwice = await api(owner, 'POST', `/shifts/${String(shift.id)}/close`, { counted_cash_cents: 0 });
  expect(closedTwice.status).toBe(409);
  expect(closedTwice.body['error']['code']).toBe('shift_closed');

  expect((await api(await guest(browser), 'POST', '/z-reports', { scope: 'shift', shift_id: shift.id })).status).toBe(401);
  await expect.poll(async () => (await api(owner, 'POST', '/z-reports', { scope: 'shift', shift_id: shift.id })).status).toBe(200);
  const report = (await api(owner, 'POST', '/z-reports', { scope: 'shift', shift_id: shift.id })).body;
  expect(report).toMatchObject({ scope: 'shift', shift_id: shift.id, vat_lines: [{ vat_rate_bp: 1000 }] });
  expect(report['invoice_count']).toBeGreaterThanOrEqual(1);
  expect(report['total_cents']).toBeGreaterThanOrEqual(invoice['total_cents']);
  expect(report['base_cents'] + report['vat_cents']).toBe(report['total_cents']);
  expect(report['cash_cents']).toBeGreaterThanOrEqual(invoice['total_cents']);

  const again = await api(owner, 'POST', '/z-reports', { scope: 'shift', shift_id: shift.id });
  expect(again.body).toEqual(report);
  expect((await api(owner, 'POST', '/z-reports', { scope: 'day', business_date: '2031-01-01' })).body['error']['code']).toBe('period_not_closed');
  expect((await api(owner, 'POST', '/z-reports', { scope: 'week' })).status).toBe(422);
});

test('the owner downloads a period as a CSV or an A3 file through a signed link, and the same period is written once', async ({ browser }) => {
  const owner = await staff(browser, OWNER);
  const sala = await staff(browser, SALA);
  const id = await collectedAndPaid(browser, owner, sala);
  await expect.poll(async () => (await api(sala, 'POST', `/orders/${id}/invoice`, { kind: 'simplified' })).status).toBe(200);
  const invoice = (await api(sala, 'POST', `/orders/${id}/invoice`, { kind: 'simplified' })).body;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
  const from = new Date(Date.parse(today) - Math.floor(Math.random() * 300 + 2) * 86_400_000).toISOString().slice(0, 10);
  const period = { target: 'csv', from, to: today };

  expect((await api(sala, 'POST', '/accounting/exports', period)).status).toBe(403);
  const sent = await api(owner, 'POST', '/accounting/exports', period);
  expect(sent.status).toBe(200);
  expect(sent.body).toMatchObject({ ...period, status: 'sent' });
  expect((await api(owner, 'POST', '/accounting/exports', period)).body['id']).toBe(sent.body['id']);

  const link = String(sent.body['download_url']);
  expect(new URL(link).searchParams.get('X-Amz-Expires')).toBe('86400');
  const file = await downloadFrom(link);
  expect(file.status).toBe(200);
  expect(file.text).toContain('fecha;numero;tipo;');
  expect(file.text).toContain(`;S-${String(invoice['number'])};simplified;`);
  expect((await downloadFrom(link.replace(/X-Amz-Signature=\w{4}/, 'X-Amz-Signature=0000'))).status).toBe(403);

  const a3 = await api(owner, 'POST', '/accounting/exports', { ...period, target: 'a3' });
  const lines = (await downloadFrom(String(a3.body['download_url']))).text.split('\r\n').slice(0, -1);
  expect(lines.length).toBeGreaterThan(1);
  expect(lines.every((line) => line.length === 254)).toBe(true);

  expect((await api(owner, 'POST', '/accounting/exports', { target: 'sage', from, to: today })).status).toBe(422);
  expect((await api(owner, 'POST', '/accounting/exports', { target: 'a3', from, to: '2099-01-01' })).status).toBe(422);
});
