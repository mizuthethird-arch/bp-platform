import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';
import { clearMailbox, latestMailTo } from './helpers/mailpit.ts';
import { keepBarOpen } from './helpers/open-all-day.ts';
import { ensureOpenShift } from './helpers/shift.ts';
import { clearRequests, requestsReceived } from './helpers/wiremock.ts';

test.describe.configure({ mode: 'serial' });
test.afterEach(closeContexts);
keepBarOpen();

const PASSWORD = 'Str0ng!Pass#1';
const PIN = '4321';
const PUBLIC = 'https://public.bp.localhost';
const DAY_MS = 24 * 60 * 60 * 1000;

function call(page: Page, method: string, path: string, body?: object, extra: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  return page.evaluate(
    async ([verb, url, json, headers]) => {
      const csrf = () => document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      if (csrf() === '') await fetch('/api/v1/staff/auth/csrf');
      const response = await fetch(`/api/v1${url}`, {
        method: verb,
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf(), ...headers },
        body: json || null,
      });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    [method, path, body ? JSON.stringify(body) : '', extra] as const,
  );
}

async function owner(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/api/v1/menu');
  expect((await call(page, 'POST', '/staff/auth/login', { email: 'encargado@example.com', password: PASSWORD })).status).toBe(200);
  return page;
}

async function setOnlinePayment(staff: Page, on: boolean): Promise<void> {
  const proof = await staff.evaluate(async (pin) => {
    const csrf = document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
    const headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf };
    const response = await fetch('/api/v1/staff/auth/confirm-pin', { method: 'POST', headers, body: JSON.stringify({ pin }) });
    return response.headers.get('X-Pin-Confirmation');
  }, PIN);
  const saved = await call(staff, 'PATCH', '/venue/settings', { online_payment_enabled: on }, { 'X-Pin-Confirmation': String(proof) });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
}

/** Orders one dish from the carta, to pay at pickup, and answers its id. */
async function placeOrder(page: Page, giftCard?: string): Promise<string> {
  await page.goto('/carta');
  const add = page.locator('button[data-add]:not([disabled])').first();
  await expect(add).toBeVisible({ timeout: 8000 });
  await add.click();
  await page.locator('[data-island="cart"] a').click();
  await expect(page.locator('.sum.tot')).toContainText('€');
  await page.getByLabel('Nombre').fill('Grupo cinco');
  if (giftCard !== undefined) {
    await page.getByLabel('Tarjeta regalo').fill(giftCard);
    await page.getByRole('button', { name: 'Usar', exact: true }).click();
    await expect(page.locator('#co-gift-note')).toContainText('Saldo');
  }
  await page.getByRole('button', { name: 'Hacer el pedido' }).click();
  await expect(page).toHaveURL(/\/pedido\?id=/, { timeout: 20_000 });
  return new URL(page.url()).searchParams.get('id') ?? '';
}

test('a gift card is bought on payments-sim, mailed, and pays part of an order', async ({ browser, page }) => {
  const staff = await owner(browser);
  await ensureOpenShift(staff);
  await setOnlinePayment(staff, true);
  const address = `regalo-${Date.now()}@example.com`;
  try {
    await page.goto('/tarjeta-regalo');
    await page.getByRole('button', { name: 'Otro' }).click();
    await page.getByLabel(/Importe en euros/).fill('5');
    await page.getByLabel('Para (email)').fill(address);
    await page.getByRole('button', { name: /^Pagar 5,00/ }).click();
    await expect(page).toHaveURL(/^https:\/\/pay\.bp\.localhost\/s\//, { timeout: 20_000 });
    await expect(latestMailTo(address, 1500)).rejects.toThrow('No mail');
    await page.getByRole('button', { name: '3-D Secure' }).click();
    await page.getByRole('button', { name: 'Autenticar' }).click();
    await page.getByRole('link', { name: 'Volver' }).click();
    await expect(page.getByRole('heading', { name: '¡Tarjeta enviada!' })).toBeVisible({ timeout: 20_000 });

    const code = /BPRZ(?:-[0-9A-Z]{4}){4}/.exec(await latestMailTo(address, 15_000))?.[0] ?? '';
    expect(code).not.toBe('');

    const orderId = await placeOrder(page, code);
    const order = (await call(staff, 'GET', `/orders/${orderId}`)).body as { total_cents: number };
    const left = await call(page, 'POST', '/gift-cards/balance', { code });
    expect(left.body.balance_cents).toBe(Math.max(0, 500 - order.total_cents));

    const again = await call(page, 'POST', '/gift-cards/redeem', { code, order_id: orderId });
    expect(again.status).toBeLessThan(500);
    expect((await call(page, 'POST', '/gift-cards/balance', { code })).body.balance_cents).toBe(left.body.balance_cents);
  } finally {
    await setOnlinePayment(staff, false);
  }
});

test('a wrong gift card code says nothing about other cards', async ({ page }) => {
  await page.goto('/carta');
  const answer = await call(page, 'POST', '/gift-cards/balance', { code: 'BPRZ-AAAA-AAAA-AAAA-AAAA' });
  expect(answer.status).toBe(404);
  expect(answer.body.error.code).toBe('gift_card_invalid');
});

test('a table asked for on the web reaches the bar, which confirms it by SMS', async ({ browser, page }) => {
  await clearRequests();
  await page.goto('/reservar');
  const date = new Date(Date.now() + 3 * DAY_MS).toISOString().slice(0, 10);
  await page.getByRole('button', { name: '4', exact: true }).click();
  await page.getByLabel('Día').fill(date);
  await page.getByRole('button', { name: /Libre/ }).first().click();
  const name = `Mesa ${Date.now()}`;
  await page.getByLabel('Nombre').fill(name);
  await page.getByLabel('Teléfono').fill('+34 600 111 333');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: /^Pedir mesa para 4/ }).click();
  await expect(page.getByRole('heading', { name: 'Petición recibida' })).toBeVisible();

  const staff = await owner(browser);
  const day = await call(staff, 'GET', `/reservations?date=${date}`);
  const request = (day.body.items as { id: string; name: string; status: string }[]).find((item) => item.name === name);
  expect(request?.status).toBe('pending');
  const confirmed = await call(staff, 'PATCH', `/reservations/${request?.id ?? ''}`, { status: 'confirmed' });
  expect(confirmed).toMatchObject({ status: 200, body: { status: 'confirmed' } });
  await expect.poll(async () => JSON.stringify(await requestsReceived('sms-whatsapp')), { timeout: 15_000 }).toContain('600111333');
  expect((await call(page, 'GET', `/reservations?date=${date}`)).status).toBe(401);
});

test('a guest signs up for an event until it is full, and takes it back', async ({ browser, page }) => {
  const staff = await owner(browser);
  const title = `Noite de proba ${Date.now()}`;
  const created = await call(staff, 'POST', '/events', {
    title,
    category: 'football',
    starts_at: '2099-02-10T20:00:00.000Z',
    status: 'published',
    capacity: 3,
    rsvp_enabled: true,
  });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  try {
    await page.goto('/agenda');
    const card = page.locator('li.evt').filter({ hasText: title }).first();
    await expect(card).toBeVisible({ timeout: 40_000 });
    await page.getByRole('button', { name: 'Música', exact: true }).click();
    await expect(page.getByText(title)).toHaveCount(0);
    await page.getByRole('button', { name: 'Fútbol', exact: true }).click();
    await card.getByText('¿Vienes?').click();
    await card.getByLabel('Nombre').fill('Uxía');
    await card.getByRole('button', { name: 'Una persona más' }).click();
    await card.getByRole('button', { name: 'Me apunto' }).click();
    await expect(card.getByText('¡Apuntados! Personas: 2')).toBeVisible();

    const full = await call(page, 'POST', `/events/${created.body.id}/rsvp`, { name: 'Brais', party_size: 2 }, { 'Idempotency-Key': crypto.randomUUID() });
    expect(full).toMatchObject({ status: 409, body: { error: { code: 'event_full' } } });
    expect((await call(staff, 'GET', `/events/${created.body.id}/rsvps`)).body.going).toBe(2);

    await card.getByRole('button', { name: 'Ya no puedo ir' }).click();
    await expect(card.getByText('¿Vienes?')).toBeVisible();
    expect((await call(page, 'GET', `/events/${created.body.id}/rsvp`)).body.going).toBe(0);
  } finally {
    await call(staff, 'DELETE', `/events/${created.body.id}`);
  }
});

test('who waits hears once when the orders are back', async ({ browser, page }) => {
  const staff = await owner(browser);
  await clearMailbox();
  const address = `aviso-${Date.now()}@example.com`;
  expect((await call(staff, 'POST', '/venue/pause', { duration: '15m' })).status).toBeLessThan(300);
  try {
    await page.goto(PUBLIC);
    await expect(page.getByText('Avísame cuando vuelvan los pedidos')).toBeVisible({ timeout: 10_000 });
    await page.getByLabel('Teléfono o email').fill(address);
    await page.getByRole('checkbox', { name: /Acepto que me escribáis/ }).check();
    await page.getByRole('button', { name: 'Avisarme' }).click();
    await expect(page.getByText('Te avisaremos una sola vez')).toBeVisible();
  } finally {
    expect((await call(staff, 'DELETE', '/venue/pause')).status).toBe(200);
  }
  expect(await latestMailTo(address, 20_000)).not.toBe('');
  await expect(async () => {
    const entry = (await call(staff, 'GET', '/waitlist')).body.items[0] as { notified_at: string | null };
    expect(entry.notified_at).not.toBeNull();
  }).toPass({ timeout: 10_000 });
});

test('taps made without network apply once and in order, and a late one is a conflict', async ({ browser, page }) => {
  const staff = await owner(browser);
  const orderId = await placeOrder(page);
  const op = (to: string) => ({ id: crypto.randomUUID(), kind: 'order_status', order_id: orderId, to, tapped_at: new Date().toISOString() });
  const ops = [op('preparing'), op('ready')];
  const first = await call(staff, 'POST', '/sync', { ops });
  expect(first.body.results.map((r: { result: string }) => r.result)).toEqual(['applied', 'applied']);
  expect((await call(staff, 'POST', '/sync', { ops })).body).toEqual(first.body);
  const late = await call(staff, 'POST', '/sync', { ops: [op('preparing')] });
  expect(late.body.results[0]).toMatchObject({ result: 'conflict', status: 'ready' });
  expect((await call(page, 'POST', '/sync', { ops })).status).toBe(401);
});

test('the page counter works without cookies and takes only the steps it knows', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const counted = page.waitForResponse((response) => response.url().endsWith('/api/v1/analytics/events'));
  await page.goto('/historia');
  const response = await counted;
  expect(response.status()).toBe(204);
  expect((await response.allHeaders())['set-cookie']).toBeUndefined();
  expect(response.request().postDataJSON()).toEqual({ name: 'page_view', page: '/historia', lang: 'es' });
  expect(await context.cookies()).toEqual([]);
  expect((await call(page, 'POST', '/analytics/events', { name: 'who_is_it', page: '/', lang: 'es' })).status).toBe(422);
  expect((await call(page, 'POST', '/analytics/events', { name: 'page_view', page: '/', lang: 'es', email: 'a@b.es' })).status).toBe(422);
});
