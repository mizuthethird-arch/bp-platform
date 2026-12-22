import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { signInSharedCustomer } from './helpers/shared-customer.ts';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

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

async function customer(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/api/v1/menu');
  await signInSharedCustomer((method, path, body) => api(page, method, path, body));
  return page;
}

const cardsOf = async (page: Page): Promise<{ id: string; brand: string; last4: string }[]> =>
  (await api(page, 'GET', '/me/payment-methods')).body['payment_methods'];

test('an account holder saves a card on payments-sim, sees brand and last 4, and removes it', async ({ browser }) => {
  const holder = await customer(browser);
  const before = (await cardsOf(holder)).length;

  const setup = await api(holder, 'POST', '/me/payment-methods/setup');
  expect(setup.status).toBe(201);
  expect(String(setup.body['redirect_url'])).toMatch(/^https:\/\/pay\.bp\.localhost\/setup\/seti_/);

  const provider = await holder.context().newPage();
  await provider.goto(String(setup.body['redirect_url']));
  await provider.getByLabel('Mastercard ···· 4444').check();
  await provider.getByRole('button', { name: 'Guardar tarjeta' }).click();
  await expect(provider.getByRole('heading', { name: 'Estado: saved' })).toBeVisible();

  await expect.poll(async () => (await cardsOf(holder)).length, { timeout: 15_000 }).toBe(before + 1);
  const card = (await cardsOf(holder))[0] as Record<string, unknown>;
  expect(card).toMatchObject({ brand: 'mastercard', last4: '4444' });
  expect(Object.keys(card).sort()).toEqual(['brand', 'created_at', 'id', 'last4']);

  expect((await api(holder, 'DELETE', `/me/payment-methods/${randomUUID()}`)).status).toBe(404);

  expect((await api(holder, 'DELETE', `/me/payment-methods/${String(card['id'])}`)).status).toBe(204);
  expect((await cardsOf(holder)).map((saved) => saved.id)).not.toContain(card['id']);
});

test('the saved cards need a customer session', async ({ page }) => {
  await page.goto('/api/v1/menu');
  expect((await api(page, 'GET', '/me/payment-methods')).status).toBe(401);
  expect((await api(page, 'POST', '/me/payment-methods/setup')).status).toBe(401);
});
