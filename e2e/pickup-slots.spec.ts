import { expect, test, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';

interface Slots {
  date: string;
  slots: { starts_at: string; remaining: number }[];
}

/** A business date a week ahead, so the result does not depend on the time of the run. */
const nextWeek = () => new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);

const call = (page: Page, method: string, path: string, body?: unknown) =>
  page.evaluate(
    async ([verb, url, json]) => {
      await fetch('/api/v1/staff/auth/csrf');
      const csrf = document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      const response = await fetch(url, {
        method: verb,
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
        ...(json === '' ? {} : { body: json }),
      });
      const text = await response.text();
      return { status: response.status, body: (text === '' ? null : JSON.parse(text)) as unknown };
    },
    [method, path, body === undefined ? '' : JSON.stringify(body)] as const,
  );

const slots = async (page: Page, date: string): Promise<Slots> =>
  (await call(page, 'GET', `/api/v1/pickup-slots?date=${date}`)).body as Slots;

test('anyone sees the pickup slots, and a closure added by staff removes them', async ({ page }) => {
  await page.goto('/api/v1/menu');
  const date = nextWeek();

  expect((await slots(page, date)).date).toBe(date);
  expect((await call(page, 'GET', '/api/v1/pickup-slots?date=nonsense')).status).toBe(400);
  expect((await call(page, 'GET', '/api/v1/internal/venue/rules')).status).toBe(404);

  const login = { email: 'encargado@example.com', password: PASSWORD, remember_device: false };
  expect((await call(page, 'POST', '/api/v1/staff/auth/login', login)).status).toBe(200);

  const listed = (await call(page, 'GET', '/api/v1/venue/closures')).body as { closures: { id: string; date: string }[] };
  for (const left of listed.closures.filter((closure) => closure.date === date)) {
    await call(page, 'DELETE', `/api/v1/venue/closures/${left.id}`);
  }
  await expect.poll(async () => (await slots(page, date)).slots.length).toBeGreaterThan(0);
  const before = (await slots(page, date)).slots.length;

  const added = await call(page, 'POST', '/api/v1/venue/closures', { date, closed_all_day: true });
  expect(added.status).toBeLessThan(300);
  try {
    await expect.poll(async () => (await slots(page, date)).slots.length).toBe(0);
  } finally {
    const { id } = added.body as { id: string };
    expect((await call(page, 'DELETE', `/api/v1/venue/closures/${id}`)).status).toBeLessThan(300);
  }
  await expect.poll(async () => (await slots(page, date)).slots.length).toBe(before);
});
