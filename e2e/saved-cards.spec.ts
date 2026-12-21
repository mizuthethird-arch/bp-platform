import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import './helpers/close-contexts.ts';

const PASSWORD = 'Str0ng!Pass#1';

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

async function newCustomer(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/api/v1/menu');
  const created = await api(page, 'POST', '/auth/register', {
    email: `tarjeta-${randomUUID().slice(0, 8)}@example.com`,
    password: PASSWORD,
    display_name: 'Cliente tarjeta',
    consents: { terms: true },
  });
  expect(created.status).toBe(201);
  return page;
}

test('an account holder saves a card on payments-sim, sees brand and last 4, and removes it', async ({ browser }) => {
  const customer = await newCustomer(browser);
  expect((await api(customer, 'GET', '/me/payment-methods')).body).toEqual({ payment_methods: [] });

  const setup = await api(customer, 'POST', '/me/payment-methods/setup');
  expect(setup.status).toBe(201);
  expect(String(setup.body['redirect_url'])).toMatch(/^https:\/\/pay\.bp\.localhost\/setup\/seti_/);

  const provider = await customer.context().newPage();
  await provider.goto(String(setup.body['redirect_url']));
  await provider.getByLabel('Mastercard ···· 4444').check();
  await provider.getByRole('button', { name: 'Guardar tarjeta' }).click();
  await expect(provider.getByRole('heading', { name: 'Estado: saved' })).toBeVisible();

  let cards: Answer = { status: 0, body: {} };
  await expect
    .poll(async () => (cards = await api(customer, 'GET', '/me/payment-methods')).body['payment_methods']?.length, {
      timeout: 15_000,
    })
    .toBe(1);
  const card = cards.body['payment_methods'][0];
  expect(card).toMatchObject({ brand: 'mastercard', last4: '4444' });
  expect(Object.keys(card).sort()).toEqual(['brand', 'created_at', 'id', 'last4']);

  const other = await newCustomer(browser);
  expect((await api(other, 'DELETE', `/me/payment-methods/${String(card.id)}`)).status).toBe(404);

  expect((await api(customer, 'DELETE', `/me/payment-methods/${String(card.id)}`)).status).toBe(204);
  expect((await api(customer, 'GET', '/me/payment-methods')).body).toEqual({ payment_methods: [] });
});

test('the saved cards need a customer session', async ({ page }) => {
  await page.goto('/api/v1/menu');
  expect((await api(page, 'GET', '/me/payment-methods')).status).toBe(401);
  expect((await api(page, 'POST', '/me/payment-methods/setup')).status).toBe(401);
});
