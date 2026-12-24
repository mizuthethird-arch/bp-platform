import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { latestMailTo } from './helpers/mailpit.ts';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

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

async function guest(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/api/v1/menu');
  return page;
}

async function newCustomer(browser: Browser): Promise<{ page: Page; email: string }> {
  const page = await guest(browser);
  const email = `cliente-${randomUUID().slice(0, 8)}@example.com`;
  const created = await api(page, 'POST', '/auth/register', {
    email,
    password: PASSWORD,
    display_name: 'Cliente e2e',
    consents: { terms: true },
  });
  expect(created.status).toBe(201);
  return { page, email };
}

test('a customer saves the profile, preferences and consents and confirms a new email', async ({ browser }) => {
  const { page, email } = await newCustomer(browser);

  const saved = await api(page, 'PATCH', '/me', { display_name: 'Ana Pérez', phone: '+34 986 123 456' });
  expect(saved.status).toBe(200);
  expect(saved.body).toMatchObject({ email, display_name: 'Ana Pérez', phone: '+34986123456' });

  const defaults = await api(page, 'GET', '/me/preferences');
  expect(defaults.body).toEqual({ notify_ready: true, preferred_payment: 'at_pickup', language: 'es', allergen_filter: [] });
  const changed = await api(page, 'PATCH', '/me/preferences', { language: 'gl', allergen_filter: ['gluten', 'molluscs'] });
  expect(changed.status).toBe(200);
  expect((await api(page, 'GET', '/me/preferences')).body).toMatchObject({ language: 'gl', allergen_filter: ['gluten', 'molluscs'] });

  const policy = { policy_version: '2027-01', source: 'pwa' };
  expect((await api(page, 'POST', '/me/consents', { kind: 'privacy', granted: true, ...policy })).status).toBe(201);
  expect((await api(page, 'POST', '/me/consents', { kind: 'marketing', granted: true, ...policy })).status).toBe(201);
  expect((await api(page, 'POST', '/me/consents', { kind: 'marketing', granted: false, ...policy })).status).toBe(201);
  const withdrawn = await api(page, 'POST', '/me/consents', { kind: 'privacy', granted: false, ...policy });
  expect(withdrawn.status).toBe(409);
  expect(withdrawn.body['error']['code']).toBe('use_account_delete');
  const list = await api(page, 'GET', '/me/consents');
  const byKind = Object.fromEntries((list.body['consents'] as { kind: string; granted: boolean }[]).map((item) => [item.kind, item.granted]));
  expect(byKind).toEqual({ privacy: true, marketing: false });

  const newEmail = `nuevo-${randomUUID().slice(0, 8)}@example.com`;
  const pending = await api(page, 'PATCH', '/me', { email: newEmail });
  expect(pending.status).toBe(202);
  expect(pending.body).toEqual({ status: 'pending_confirmation', pending_email: newEmail });
  expect((await api(page, 'GET', '/me')).body['email']).toBe(email);
  const token = /#token=([A-Za-z0-9_-]+)/.exec(await latestMailTo(newEmail))?.[1] ?? '';
  expect(token).toHaveLength(43);
  const confirmed = await api(page, 'POST', '/me/email/confirm', { token });
  expect(confirmed.status).toBe(200);
  expect(confirmed.body['email']).toBe(newEmail);
  expect((await api(page, 'POST', '/me/email/confirm', { token })).status).toBe(400);
  expect((await api(page, 'GET', '/me')).body['email']).toBe(newEmail);
});

test('a customer cannot take another email and nobody else reads the choices', async ({ browser }) => {
  const first = await newCustomer(browser);
  const second = await newCustomer(browser);
  const taken = await api(second.page, 'PATCH', '/me', { email: first.email });
  expect(taken.status).toBe(409);
  expect(taken.body['error']['code']).toBe('email_taken');

  await api(first.page, 'PATCH', '/me/preferences', { language: 'gl' });
  expect((await api(second.page, 'GET', '/me/preferences')).body['language']).toBe('es');
  expect((await api(second.page, 'PATCH', '/me/preferences', { theme: 'dark' })).status).toBe(400);

  const anonymous = await guest(browser);
  expect((await api(anonymous, 'GET', '/me/preferences')).status).toBe(401);
  expect((await api(anonymous, 'POST', '/me/consents', { kind: 'push', granted: true, policy_version: '1', source: 'pwa' })).status).toBe(401);

  const staff = await guest(browser);
  const login = await api(staff, 'POST', '/staff/auth/login', { email: 'encargado@example.com', password: PASSWORD, remember_device: false });
  expect(login.status).toBe(200);
  expect((await api(staff, 'GET', '/me/preferences')).status).toBe(401);
  expect((await api(staff, 'PATCH', '/me', { display_name: 'X' })).status).toBe(401);
});
