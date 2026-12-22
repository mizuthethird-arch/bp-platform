import { expect, test, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto('/api/v1/menu');
  const status = await page.evaluate(
    async ([user, password]) => {
      await fetch('/api/v1/staff/auth/csrf');
      const csrf = document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      const response = await fetch('/api/v1/staff/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
        body: JSON.stringify({ email: user, password, remember_device: false }),
      });
      return response.status;
    },
    [email, PASSWORD] as const,
  );
  expect(status).toBe(200);
}

const read = (page: Page, query: string) =>
  page.evaluate(async (path) => {
    const response = await fetch(path);
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  }, `/api/v1/orders${query}`);

test('the gateway serves the order list from bp-ordering to staff only', async ({ page }) => {
  await page.goto('/api/v1/menu');
  expect((await read(page, '')).status).toBe(401);

  await signIn(page, 'encargado@example.com');
  const list = await read(page, '?period=last_7_days&limit=5');
  expect(list.status).toBe(200);
  /** next_cursor only exists in bp-ordering, so this also proves the monolith no longer answers. */
  expect(list.body).toMatchObject({ data: expect.any(Array) as unknown });
  expect(list.body).toHaveProperty('next_cursor');

  expect((await read(page, '?limit=101')).status).toBe(400);
  expect((await read(page, '?cursor=nonsense')).status).toBe(400);
});
