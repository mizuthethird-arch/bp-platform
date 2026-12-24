import { createHmac, randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);
test.describe.configure({ retries: 0 });

const PASSWORD = 'Str0ng!Pass#1';
const EXEMPT_OWNER = 'encargado@example.com';
const NEW_OWNER = 'propietaria@security.test';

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

const codeOf = (answer: Answer) => [answer.status, answer.body['error']?.['code']];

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

async function typePassword(page: Page, email: string): Promise<void> {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Continuar con correo' }).click();
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.locator('input[name="password"]').press('Enter');
}

test('T236: an exempt owner signs in with the password alone, as before', async ({ browser }) => {
  const page = await visitor(browser);
  await typePassword(page, EXEMPT_OWNER);
  await expect(page).toHaveURL(/dashboard/, { timeout: 20_000 });
  expect((await done(page, 200, 'GET', '/me/mfa'))['required']).toBe(false);
  await done(page, 200, 'GET', '/staff');
});

test('T236: any other owner sets up the app to get in, and needs its code the next time', async ({ browser }) => {
  test.setTimeout(120_000);
  const login = { email: NEW_OWNER, password: PASSWORD, remember_device: false };
  const outside = await visitor(browser);
  const asked = await api(outside, 'POST', '/staff/auth/login', login);
  expect(codeOf(asked)).toEqual([403, 'second_factor_required']);
  expect(asked.body['error']).toMatchObject({ step: 'setup', methods: ['totp', 'passkey'] });
  expect((await api(outside, 'GET', '/staff/auth/me')).status).toBe(401);
  expect((await api(outside, 'GET', '/staff')).status).toBe(401);

  const page = await visitor(browser);
  await typePassword(page, NEW_OWNER);
  await expect(page).toHaveURL(/\/auth\/second-factor/, { timeout: 20_000 });
  await page.getByRole('button', { name: /App de autenticación/ }).click();
  const secret = (await page.locator('code').innerText()).replaceAll(' ', '');
  await page.getByLabel('Código de 6 cifras').fill(totpOf(secret));
  await page.getByRole('button', { name: 'Activar verificación' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: /^[0-9A-Z]{5}-[0-9A-Z]{5}$/ })).toHaveCount(10);
  await expect(page).toHaveURL(/\/auth\/second-factor/);
  await page.getByLabel('Los he guardado en un lugar seguro').check();
  await page.getByRole('button', { name: 'Terminar' }).click();
  await expect(page).toHaveURL(/dashboard/, { timeout: 20_000 });
  await done(page, 200, 'GET', '/staff');
  expect(await done(page, 200, 'GET', '/me/mfa')).toMatchObject({ required: true, totp_enabled: true, recovery_codes_left: 10 });

  const next = await visitor(browser);
  expect(codeOf(await api(next, 'POST', '/staff/auth/login', login))).toEqual([401, 'mfa_required']);
  await typePassword(next, NEW_OWNER);
  await expect(next.getByRole('heading', { name: 'Verificación en dos pasos' })).toBeVisible();
  const code = totpOf(secret, 1);
  for (const [index, digit] of [...code].entries()) await next.getByLabel(`Dígito ${index + 1}`).fill(digit);
  await expect(next).toHaveURL(/dashboard/, { timeout: 20_000 });
  await done(next, 200, 'GET', '/staff');
});
