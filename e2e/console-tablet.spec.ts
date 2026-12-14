import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';

const PASSWORD = 'Str0ng!Pass#1';
const OWNER = 'encargado@example.com';
const OWNER_PIN = '4321';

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
  await page.goto('/');
  return page;
}

async function owner(browser: Browser): Promise<Page> {
  const page = await guest(browser);
  const login = await api(page, 'POST', '/staff/auth/login', { email: OWNER, password: PASSWORD, remember_device: false });
  expect(login.status).toBe(200);
  return page;
}

async function pinConfirmation(page: Page): Promise<Record<string, string>> {
  const proof = await page.evaluate(async (pin) => {
    const csrf = document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
    const headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf };
    const response = await fetch('/api/v1/staff/auth/confirm-pin', { method: 'POST', headers, body: JSON.stringify({ pin }) });
    return response.headers.get('X-Pin-Confirmation');
  }, OWNER_PIN);
  expect(proof).not.toBeNull();
  return { 'X-Pin-Confirmation': String(proof) };
}

async function newCode(page: Page): Promise<string> {
  const issued = await api(page, 'POST', '/devices/pairing-codes', { kind: 'tablet', name: `Barra ${randomUUID().slice(0, 4)}` });
  expect(issued.status).toBe(201);
  return String(issued.body['code']);
}

test('the console is an installable app that starts on /console', async ({ browser }) => {
  const page = await guest(browser);
  const manifest = await page.evaluate(() => fetch('/manifest.webmanifest').then((response) => response.json()));
  expect(manifest.start_url).toBe('/console');
  expect(manifest.display).toBe('standalone');
  expect(manifest.icons.length).toBeGreaterThanOrEqual(3);
});

test('the service worker never caches the API or the sign-in answers', async ({ browser }) => {
  const page = await guest(browser);
  const worker = await page.evaluate(() => fetch('/sw.js').then((response) => response.text()));
  expect(worker).toContain('NetworkOnly');
  expect(worker).not.toMatch(/precache[^]*\/api\/v1/);
});

test('a wrong code is refused and a used code cannot pair a second tablet', async ({ browser }) => {
  const admin = await owner(browser);
  const tablet = await guest(browser);

  const wrong = await api(tablet, 'POST', '/devices/pair', { code: '000000' });
  expect([410, 429]).toContain(wrong.status);
  expect((await api(tablet, 'POST', '/devices/pair', { code: '12ab' })).status).toBe(400);

  const code = await newCode(admin);
  expect((await api(tablet, 'POST', '/devices/pair', { code })).status).toBe(201);
  const second = await guest(browser);
  expect((await api(second, 'POST', '/devices/pair', { code })).status).toBe(410);
});

test('a paired tablet is dropped within 1 s of its heartbeat once the owner forgets it', async ({ browser }) => {
  const admin = await owner(browser);
  const tablet = await guest(browser);
  const code = await newCode(admin);
  const paired = await api(tablet, 'POST', '/devices/pair', { code });
  expect(paired.status).toBe(201);
  expect((await api(tablet, 'POST', '/devices/heartbeat')).status).toBe(200);

  const id = String(paired.body['device']?.id ?? paired.body['id']);
  const forgotten = await api(admin, 'DELETE', `/devices/${id}`, undefined, await pinConfirmation(admin));
  expect(forgotten.status).toBe(204);

  const started = Date.now();
  expect((await api(tablet, 'POST', '/devices/heartbeat')).status).toBe(401);
  expect(Date.now() - started).toBeLessThan(1000);
});

test('the pairing screen shows a clear message for a wrong code', async ({ browser }) => {
  const page = await guest(browser);
  await page.goto('/pair');
  for (const digit of '000000') await page.keyboard.press(digit);
  await expect(page.getByRole('alert')).toBeVisible();
});

test('the console starts offline with a clear state', async ({ browser }) => {
  const admin = await owner(browser);
  await admin.goto('/console');
  await expect(admin.getByText('En línea')).toBeVisible();
  await admin.context().setOffline(true);
  await expect(admin.getByText('Sin conexión').first()).toBeVisible({ timeout: 10000 });
  await admin.context().setOffline(false);
});
