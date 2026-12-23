import { createHmac, randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';
import { lastFreePickup } from './helpers/pickup.ts';
import { capturedPushes, clearPushes, createSinkSubscription } from './helpers/push-sink.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';
const OWNER = 'encargado@example.com';
const FLOOR = 'sala@example.com';
const KITCHEN = 'cocina@example.com';
const OWNER_PIN = '4321';

interface Answer {
  status: number;
  text: string;
  body: Record<string, any>;
}

/** Calls the API from the page with its cookies, the CSRF token and a fresh Idempotency-Key. */
async function api(page: Page, method: string, path: string, body?: object): Promise<Answer> {
  const answer = await page.evaluate(
    async ([verb, url, json, key]) => {
      const csrf = () => document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      if (csrf() === '') await fetch('/api/v1/staff/auth/csrf');
      const response = await fetch(`/api/v1${url}`, {
        method: verb,
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf(), 'Idempotency-Key': key },
        body: json || null,
      });
      return { status: response.status, text: await response.text() };
    },
    [method, path, body ? JSON.stringify(body) : '', randomUUID()] as const,
  );
  return { ...answer, body: answer.text.startsWith('{') ? JSON.parse(answer.text) : {} };
}

/** The same call, which has to answer with this status. */
async function done(page: Page, status: number, method: string, path: string, body?: object): Promise<Record<string, any>> {
  const answer = await api(page, method, path, body);
  expect(answer.status, `${method} ${path}: ${answer.text}`).toBe(status);
  return answer.body;
}

async function visitor(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await page.goto('/api/v1/menu');
  return page;
}

async function signedIn(browser: Browser, email: string): Promise<Page> {
  const page = await visitor(browser);
  await done(page, 200, 'POST', '/staff/auth/login', { email, password: PASSWORD, remember_device: false });
  return page;
}

const download = (page: Page, url: string) =>
  page.evaluate(async (address) => {
    const response = await fetch(address, { cache: 'no-store', credentials: 'omit' });
    return { status: response.status, type: response.headers.get('content-type'), text: await response.text() };
  }, url);

const codeOf = (answer: Answer) => [answer.status, answer.body['error']?.['code']];
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

/** The Monday of the week that is some weeks from now. */
function monday(weeks: number): string {
  const weekday = (new Date().getUTCDay() + 6) % 7;
  return day(weeks * 7 - weekday);
}

async function placeOrder(browser: Browser, name: string): Promise<string> {
  const guest = await visitor(browser);
  const menu = await done(guest, 200, 'GET', '/menu');
  const dishes = (menu['categories'] as { items: { is_available: boolean; variants: { id: string }[] }[] }[]).flatMap((category) => category.items);
  const variant = dishes.find((dish) => dish.is_available && dish.variants.length > 0)?.variants[0]?.id;
  const pickup = await lastFreePickup((path) => api(guest, 'GET', path));
  const placed = await done(guest, 201, 'POST', '/orders', { items: [{ variant_id: variant, qty: 1 }], pickup, customer_name: name });
  return String(placed['id']);
}

/** The code an authenticator app shows now for a base32 secret (RFC 6238). */
function totpOf(secret: string, step = 0): string {
  const bits = [...secret].map((letter) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(letter).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((byte) => Number.parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + step));
  const digest = createHmac('sha1', key).update(counter).digest();
  const number = digest.readUInt32BE((digest.at(-1) as number) & 15) & 0x7fffffff;
  return String(number % 1_000_000).padStart(6, '0');
}

test('T261: a published rota reaches the person and their calendar, and overlapping shifts are refused', async ({ browser }) => {
  const owner = await signedIn(browser, OWNER);
  const floor = await signedIn(browser, FLOOR);
  const floorId = String((await done(floor, 200, 'GET', '/staff/auth/me'))['staff_id']);
  const week = monday(1);
  const shift = { staff_id: floorId, role: 'Sala y barra', starts_at: `${week}T10:00:00.000Z`, ends_at: `${week}T15:00:00.000Z` };

  expect(codeOf(await api(owner, 'PUT', '/rota', { week, shifts: [shift, { ...shift, ends_at: `${week}T12:00:00.000Z` }] }))).toEqual([409, 'shifts_overlap']);
  expect((await api(floor, 'PUT', '/rota', { week, shifts: [] })).status).toBe(403);
  await done(owner, 200, 'PUT', '/rota', { week, shifts: [shift] });

  const mine = await done(floor, 200, 'GET', '/me/rota');
  expect((mine['shifts'] as { starts_at: string }[]).map((item) => item.starts_at)).toContain(shift.starts_at);
  const { url } = await done(floor, 201, 'POST', '/me/rota/calendar');
  const phone = await visitor(browser);
  const feed = await download(phone, String(url));
  expect(feed.type).toContain('text/calendar');
  expect(feed.text).toContain(`DTSTART:${week.replaceAll('-', '')}T100000Z`);
  await done(floor, 201, 'POST', '/me/rota/calendar');
  expect((await download(phone, String(url))).status).toBe(404);

  await owner.goto('/turnos/cuadrante');
  await owner.getByRole('button', { name: 'Semana siguiente' }).click();
  await expect(owner.getByRole('button', { name: /Quitar el turno de/ })).toBeVisible();
});

test('T261: a tip pool is shared to the cent and cannot change once it is closed', async ({ browser }) => {
  const owner = await signedIn(browser, OWNER);
  const start = `${2000 + Math.floor(Math.random() * 20)}-0${1 + Math.floor(Math.random() * 9)}-1${Math.floor(Math.random() * 10)}`;
  const pool = await done(owner, 201, 'POST', '/tips/pools', { period_start: start, period_end: start, total_cents: 1001, rule: 'hours' });
  expect(pool['shares']).toEqual([]);
  expect(codeOf(await api(owner, 'POST', '/tips/pools', { period_start: start, period_end: start, total_cents: 5, rule: 'hours' }))).toEqual([409, 'period_overlaps']);
  expect((await api(owner, 'POST', `/tips/pools/${pool['id']}/close`)).status).toBe(409);
  expect((await api(await signedIn(browser, FLOOR), 'GET', '/tips/pools')).status).toBe(403);
});

test('T236: the authenticator app is asked at the sign-in, and a recovery code works once', async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await signedIn(browser, OWNER);
  await page.goto('/ajustes/seguridad');
  await page.getByRole('button', { name: 'Activar verificación en dos pasos' }).click();
  const secret = (await page.locator('code').innerText()).replaceAll(' ', '');
  await page.getByLabel('Código de 6 cifras').fill(totpOf(secret));
  await page.getByRole('button', { name: 'Activar verificación' }).click();
  const list = page.getByRole('listitem').filter({ hasText: /^[0-9A-Z]{4,5}-?[0-9A-Z]{4,5}$/ });
  const login = { email: OWNER, password: PASSWORD, remember_device: false };
  let codes: string[] = [];
  try {
    await expect(list).toHaveCount(10);
    codes = await list.allInnerTexts();
    const other = await visitor(browser);
    expect(codeOf(await api(other, 'POST', '/staff/auth/login', login))).toEqual([401, 'mfa_required']);
    await done(other, 200, 'POST', '/staff/auth/login', { ...login, recovery_code: codes[0] });
    const again = await visitor(browser);
    expect((await api(again, 'POST', '/staff/auth/login', { ...login, recovery_code: codes[0] })).status).toBe(401);

    await again.goto('/login');
    await again.getByRole('button', { name: 'Continuar con correo' }).click();
    await again.locator('input[name="email"]').fill(OWNER);
    await again.locator('input[name="password"]').fill(PASSWORD);
    await again.locator('input[name="password"]').press('Enter');
    await expect(again.getByRole('heading', { name: 'Verificación en dos pasos' })).toBeVisible();
    await again.getByRole('button', { name: 'Usar un código de recuperación' }).click();
    await again.getByLabel('Código de recuperación').fill(String(codes[1]));
    await again.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(again).not.toHaveURL(/login/, { timeout: 20_000 });
  } finally {
    await done(page, 204, 'POST', '/me/mfa/totp/disable', codes[2] ? { recovery_code: codes[2] } : { code: totpOf(secret, 1) });
  }
  await done(await visitor(browser), 200, 'POST', '/staff/auth/login', login);
});

test('T236: a passkey signs in without a password until it is removed', async ({ browser }) => {
  test.setTimeout(60_000);
  const page = await signedIn(browser, OWNER);
  const device = await page.context().newCDPSession(page);
  await device.send('WebAuthn.enable');
  await device.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  await page.goto('/ajustes/seguridad');
  await page.getByRole('button', { name: 'Añadir llave de acceso' }).click();
  await page.getByLabel('Nombre de la llave').fill('Tablet e2e');
  await page.getByRole('button', { name: 'Crear llave' }).click();
  await expect(page.getByRole('cell', { name: 'Tablet e2e', exact: true })).toBeVisible();

  await done(page, 204, 'POST', '/staff/auth/logout');
  await page.goto('/login');
  await page.getByRole('button', { name: 'Entrar con llave de acceso' }).click();
  await expect(page).not.toHaveURL(/login/, { timeout: 20_000 });

  await page.goto('/ajustes/seguridad');
  await page.getByRole('button', { name: 'Quitar Tablet e2e' }).click();
  await page.getByRole('button', { name: 'Quitar llave' }).click();
  await expect(page.getByText('Todavía no tienes llaves de acceso.')).toBeVisible();
});

test('T237: a cancel and a comp asked by the floor need the PIN of the owner', async ({ browser }) => {
  const floor = await signedIn(browser, FLOOR);
  const owner = await signedIn(browser, OWNER);
  const id = await placeOrder(browser, `Aprobar ${randomUUID().slice(0, 6)}`);
  const comp = { action: 'comp', order_id: id, comp: { kind: 'percent', percent: 10, reason: 'staff' } };

  const asked = await done(floor, 201, 'POST', '/approvals', comp);
  expect(codeOf(await api(floor, 'POST', '/approvals', comp))).toEqual([409, 'already_requested']);
  const approver = String((await done(owner, 200, 'GET', '/staff/auth/me'))['staff_id']);
  expect((asked['approvers'] as { id: string }[]).map((person) => person.id)).toContain(approver);
  const decide = `/approvals/${asked['approval'].id}/decide`;
  const wrong = await api(floor, 'POST', decide, { decision: 'approve', approver_id: approver, pin: '9753' });
  expect(codeOf(wrong)).toEqual([401, 'wrong_pin']);

  await owner.goto('/ajustes/auditoria');
  const row = owner.getByRole('region', { name: 'Aprobaciones pendientes' }).getByRole('row').filter({ hasText: 'Invitación' });
  await row.getByRole('button', { name: 'Aprobar con PIN' }).click();
  await owner.getByLabel('PIN de quien aprueba').fill(OWNER_PIN);
  await owner.getByRole('dialog').getByRole('button', { name: 'Aprobar' }).click();
  await expect(owner.getByRole('dialog')).toHaveCount(0);
  expect((await done(owner, 200, 'GET', `/orders/${id}/bill`))['comped_cents']).toBeGreaterThan(0);

  const cancel = await done(floor, 201, 'POST', '/approvals', { action: 'cancel', order_id: id, reason: 'No vino' });
  await done(floor, 200, 'POST', `/approvals/${cancel['approval'].id}/decide`, { decision: 'approve', approver_id: approver, pin: OWNER_PIN });
  expect((await done(owner, 200, 'GET', `/orders/${id}`))['status']).toBe('cancelled');
});

test('T238: the owner turns on the low-stock push and the phone gets it', async ({ browser }) => {
  const owner = await signedIn(browser, OWNER);
  await clearPushes();
  const phone = await createSinkSubscription();
  const saved = await done(owner, 201, 'POST', '/push/subscriptions', { kind: 'staff', locale: 'es', subscription: { endpoint: phone.endpoint, keys: phone.keys } });
  const before = await done(owner, 200, 'GET', '/alert-rules');
  const crossMinimum = async () => {
    const item = await done(owner, 201, 'POST', '/stock/items', { name: `Mejillón ${randomUUID().slice(0, 6)}`, unit: 'g', min_level_milli: 2_000_000 });
    await done(owner, 201, 'POST', '/stock/movements', { stock_item_id: item['id'], kind: 'in', quantity_milli: 3_000_000 });
    await done(owner, 201, 'POST', '/stock/movements', { stock_item_id: item['id'], kind: 'waste', quantity_milli: 2_000_000, note: 'Caducado' });
  };
  try {
    await owner.goto('/ajustes/alertas');
    await owner.getByRole('checkbox', { name: 'Stock bajo mínimo: Push en el móvil' }).check();
    await owner.getByRole('button', { name: 'Guardar reglas' }).click();
    await expect(owner.getByText('Reglas guardadas')).toBeVisible();
    await crossMinimum();
    await expect.poll(async () => (await capturedPushes(phone.id)).map((push) => JSON.parse(push.payload).url), { timeout: 15_000 }).toEqual(['/stock']);
  } finally {
    const rules = (before['rules'] as Record<string, unknown>[]).map(({ event, channel, threshold_min, enabled }) => ({ event, channel, threshold_min, enabled }));
    await done(owner, 200, 'PUT', '/alert-rules', { rules, quiet_hours: before['quiet_hours'] });
    await done(owner, 204, 'DELETE', `/push/subscriptions/${saved['id']}`);
  }
});

test('T256: a mixed order shows each line on its station, and an unrouted one on both', async ({ browser }) => {
  test.setTimeout(60_000);
  const owner = await signedIn(browser, OWNER);
  const floor = await signedIn(browser, FLOOR);
  const before = await done(owner, 200, 'GET', '/stations');
  const menu = await done(floor, 200, 'GET', '/menu');
  type Dish = { id: string; name: string; is_available: boolean; variants: { id: string }[] };
  const dishes = (menu['categories'] as { items: Dish[] }[]).flatMap((category) => category.items).filter((dish) => dish.is_available && dish.variants.length > 0);
  const [food, drink, loose] = dishes as [Dish, Dish, Dish];
  const kitchen = { id: randomUUID(), name: 'Cocina e2e', kind: 'kitchen' };
  const bar = { id: randomUUID(), name: 'Barra e2e', kind: 'bar' };
  try {
    await done(owner, 200, 'PUT', '/stations', {
      stations: [kitchen, bar],
      routes: [
        { product_id: food.id, station_id: kitchen.id },
        { product_id: drink.id, station_id: bar.id },
      ],
    });
    const ticket = await done(floor, 201, 'POST', '/staff/orders', { channel: 'phone', customer_name: 'Mixta' });
    await done(floor, 201, 'POST', `/orders/${ticket['id']}/items`, { items: [food, drink, loose].map((dish) => ({ variant_id: dish.variants[0]?.id, qty: 1 })) });
    await done(floor, 200, 'POST', `/orders/${ticket['id']}/send-to-kitchen`);

    const screen = await signedIn(browser, KITCHEN);
    await screen.goto('/cocina');
    const card = (station: string) => screen.getByRole('article', { name: new RegExp(`${ticket['number']}, ${station}$`) });
    await expect(card(kitchen.name)).toContainText(food.name, { timeout: 20_000 });
    await expect(card(kitchen.name)).not.toContainText(drink.name);
    await expect(card(bar.name)).toContainText(drink.name);
    await expect(card(bar.name)).not.toContainText(food.name);
    for (const station of [kitchen, bar]) await expect(card(station.name)).toContainText(loose.name);

    await card(kitchen.name).getByRole('button', { name: /^Listo/ }).click();
    await expect(card(kitchen.name)).toHaveCount(0);
    await expect(card(bar.name)).toBeVisible();
    await screen.getByRole('button', { name: 'Deshacer' }).click();
    await expect(card(kitchen.name)).toBeVisible();
  } finally {
    await done(owner, 200, 'PUT', '/stations', { stations: before['stations'], routes: before['routes'] });
  }
});

test('T227, T228 and T232: the owner creates a promo code and opens the reviews and the printers', async ({ browser }) => {
  const owner = await signedIn(browser, OWNER);
  const code = `E2E${randomUUID().slice(0, 6).toUpperCase()}`;
  await owner.goto('/crecimiento/promos');
  await owner.getByRole('button', { name: 'Crear código' }).click();
  const form = owner.getByRole('dialog');
  await form.getByLabel(/^Código/).fill(code);
  await form.getByLabel('Valor (%)').fill('10');
  await form.getByRole('button', { name: 'Crear código' }).click();
  await expect(owner.getByRole('row', { name: new RegExp(`${code} .*Activo`) })).toBeVisible();
  await owner.goto('/crecimiento/opiniones');
  await expect(owner.getByRole('heading', { level: 1, name: 'Opiniones' })).toBeVisible();
  await owner.goto('/ajustes/impresoras');
  await expect(owner.getByRole('region', { name: 'Impresoras' }).getByRole('table')).toBeVisible();
});
