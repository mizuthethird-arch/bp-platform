import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';

const PASSWORD = 'Str0ng!Pass#1';
const OWNER = 'encargado@example.com';
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

interface Answer {
  status: number;
  body: Record<string, any>;
}

/** Calls the API from the page with its cookies and the CSRF token. */
function api(page: Page, method: string, path: string, body?: object): Promise<Answer> {
  return page.evaluate(
    async ([verb, url, json]) => {
      const csrf = () => document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      if (csrf() === '') await fetch('/api/v1/staff/auth/csrf');
      const response = await fetch(`/api/v1${url}`, {
        method: verb,
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf() },
        body: json || null,
      });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    [method, path, body ? JSON.stringify(body) : ''] as const,
  );
}

async function phone(browser: Browser): Promise<Page> {
  return (await browser.newContext(PHONE)).newPage();
}

async function owner(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/login');
  expect((await api(page, 'POST', '/staff/auth/login', { email: OWNER, password: PASSWORD, remember_device: false })).status).toBe(200);
  return page;
}

const openAllDay = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, is_open: true, opens_at: '00:00', closes_at: '23:59' }));

async function withOpenBar(browser: Browser, run: (staff: Page) => Promise<void>): Promise<void> {
  const staff = await owner(browser);
  const before = await api(staff, 'GET', '/venue/hours');
  expect((await api(staff, 'DELETE', '/venue/pause')).status).toBe(200);
  expect((await api(staff, 'PUT', '/venue/hours', { days: openAllDay })).status).toBe(200);
  try {
    await run(staff);
  } finally {
    const original = (before.body['weekly'] as Record<string, unknown>[]).map(({ past_midnight: _past, ...day }) => day);
    expect((await api(staff, 'PUT', '/venue/hours', { days: original })).status).toBe(200);
  }
}

async function checkout(page: Page, name: string, path = '/carta'): Promise<string> {
  await page.goto(path);
  const add = page.locator('button[data-add]:not([disabled])').first();
  await expect(add).toBeVisible({ timeout: 8000 });
  await add.tap();
  await page.locator('[data-island="cart"] a').tap();
  await expect(page.locator('.sum.tot')).toContainText('€');
  await page.getByLabel(/^(Nombre|Nome)$/).fill(name);
  await page.getByRole('button', { name: /^(Hacer el pedido|Facer o pedido)$/ }).tap();
  await expect(page).toHaveURL(/\/pedido\?id=/);
  return new URL(page.url()).searchParams.get('id') ?? '';
}

async function register(page: Page, name: string): Promise<string> {
  const email = `m5-${randomUUID()}@example.com`;
  await page.goto('/entrar');
  await page.getByRole('button', { name: '¿No tienes cuenta? Créala' }).tap();
  await page.getByLabel('Nombre').fill(name);
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña').fill(PASSWORD);
  await page.getByRole('checkbox').first().check();
  await page.getByRole('button', { name: 'Crear cuenta' }).tap();
  await expect(page).toHaveURL(/\/cuenta$/);
  return email;
}

const fitsTheScreen = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('M5: a guest orders on a phone and follows the order until it is ready', async ({ browser }) => {
  await withOpenBar(browser, async (staff) => {
    const page = await phone(browser);
    const id = await checkout(page, 'M5 Ana');
    expect(await fitsTheScreen(page)).toBe(true);
    await expect(page.locator('.bignum')).toHaveText(/^\d+$/);
    await expect(page.locator('.ticket .tag')).toHaveText('Recibido');

    await expect.poll(async () => (await api(staff, 'GET', `/orders/${id}`)).body['status'], { timeout: 5000 }).toBe('new');
    expect((await api(staff, 'POST', `/orders/${id}/status`, { to: 'preparing' })).status).toBe(200);
    await expect(page.locator('.ticket .tag')).toHaveText('Preparando', { timeout: 5000 });
    expect((await api(staff, 'POST', `/orders/${id}/status`, { to: 'ready' })).status).toBe(200);
    await expect(page.getByRole('heading', { name: '¡Pedido listo!' })).toBeVisible({ timeout: 5000 });
    expect(await fitsTheScreen(page)).toBe(true);
  });
});

test('M5: the staff move a phone order on the console board', async ({ browser }) => {
  await withOpenBar(browser, async (staff) => {
    const name = `M5 Consola ${randomUUID().slice(0, 6)}`;
    await staff.goto('/console');
    await expect(staff.getByText('En línea')).toBeVisible();
    const id = await checkout(await phone(browser), name);

    const card = staff.getByRole('article').filter({ hasText: name });
    await expect(card).toBeVisible({ timeout: 5000 });
    await card.getByRole('button', { name: /^Empezar a preparar/ }).click();
    await expect.poll(async () => (await api(staff, 'GET', `/orders/${id}`)).body['status']).toBe('preparing');
  });
});

test('M5: an account holder orders, repeats the order and finds it in the cart', async ({ browser }) => {
  await withOpenBar(browser, async () => {
    const page = await phone(browser);
    await register(page, 'M5 Lucía');
    await checkout(page, 'M5 Lucía');

    await page.goto('/cuenta?v=pedidos');
    await expect(page.locator('.list .line')).toHaveCount(1);
    await page.getByRole('button', { name: 'Repetir' }).tap();
    await expect(page.getByRole('status')).toContainText('Hemos puesto el pedido en tu carrito.');
    const cart = await page.evaluate(() => JSON.parse(sessionStorage.getItem('bp-cart') ?? '[]') as unknown[]);
    expect(cart).toHaveLength(1);
    expect(await fitsTheScreen(page)).toBe(true);
  });
});

test('M5: a paused venue refuses the order and the Galician checkout says so', async ({ browser }) => {
  await withOpenBar(browser, async (staff) => {
    const page = await phone(browser);
    await page.goto('/gl/carta');
    const add = page.locator('button[data-add]:not([disabled])').first();
    await expect(add).toBeVisible({ timeout: 8000 });
    await add.tap();
    await page.goto('/gl/pedir');
    await expect(page.locator('.sum.tot')).toContainText('€');
    await page.getByLabel('Nome').fill('M5 pausa');
    expect((await api(staff, 'POST', '/venue/pause', { duration: 'rest_of_day', reason: 'e2e M5' })).status).toBe(200);
    try {
      await expect.poll(async () => (await api(staff, 'GET', '/pickup-slots')).body['asap'], { timeout: 3000 }).toBeNull();
      await page.getByRole('button', { name: 'Facer o pedido' }).tap();
      await expect(page.getByRole('alert')).toBeVisible({ timeout: 8000 });
      await expect(page).toHaveURL(/\/gl\/pedir$/);
    } finally {
      await api(staff, 'DELETE', '/venue/pause');
    }
  });
});

test('M5: a customer deletes the account from the phone and the order loses the name', async ({ browser }) => {
  test.setTimeout(120_000);
  await withOpenBar(browser, async (staff) => {
    const page = await phone(browser);
    const email = await register(page, 'M5 Borrada');
    const id = await checkout(page, 'M5 Borrada');
    for (const to of ['preparing', 'ready', 'collected']) {
      expect((await api(staff, 'POST', `/orders/${id}/status`, { to })).status).toBe(200);
    }

    await page.goto('/cuenta?v=privacidad');
    const button = page.getByRole('button', { name: 'Borrar cuenta para siempre' });
    await expect(button).toBeDisabled();
    await page.getByLabel('Escribe BORRAR para confirmar').fill('BORRAR');
    await button.tap();
    await expect(page.getByRole('status')).toContainText('Tu cuenta se está borrando');

    await expect.poll(async () => (await api(staff, 'GET', `/orders/${id}`)).body['customer_name'], { timeout: 60_000 }).toBeNull();
    await page.goto('/entrar');
    await page.getByLabel('Correo electrónico').fill(email);
    await page.getByLabel('Contraseña').fill(PASSWORD);
    await page.getByRole('button', { name: 'Entrar' }).tap();
    await expect(page.getByRole('alert')).toHaveText('Correo o contraseña incorrectos.');
  });
});
