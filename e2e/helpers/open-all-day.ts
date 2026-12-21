import { expect, test, type Browser, type Page } from '@playwright/test';

const openAllDay = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, is_open: true, opens_at: '06:00', closes_at: '05:59' }));

function call(page: Page, method: string, path: string, body?: object): Promise<{ status: number; body: any }> {
  return page.evaluate(
    async ([verb, url, json]) => {
      const csrf = () => document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      if (csrf() === '') await fetch('/api/v1/staff/auth/csrf');
      const headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf() };
      const response = await fetch(`/api/v1${url}`, { method: verb, cache: 'no-store', headers, body: json || null });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    [method, path, body ? JSON.stringify(body) : ''] as const,
  );
}

async function asOwner(browser: Browser, run: (staff: Page) => Promise<void>): Promise<void> {
  const context = await browser.newContext();
  const staff = await context.newPage();
  await staff.goto('/api/v1/menu');
  const login = { email: 'encargado@example.com', password: 'Str0ng!Pass#1', remember_device: false };
  expect((await call(staff, 'POST', '/staff/auth/login', login)).status).toBe(200);
  await run(staff);
  await context.close();
}

/** Keeps the bar open all day while the tests of the calling file run, so "asap" orders do not depend on the clock. */
export function keepBarOpen(): void {
  let weekly: Record<string, unknown>[] = [];
  test.beforeAll(async ({ browser }) => {
    await asOwner(browser, async (staff) => {
      weekly = (await call(staff, 'GET', '/venue/hours')).body['weekly'];
      expect((await call(staff, 'DELETE', '/venue/pause')).status).toBe(200);
      expect((await call(staff, 'PUT', '/venue/hours', { days: openAllDay })).status).toBe(200);
    });
  });
  test.afterAll(async ({ browser }) => {
    await asOwner(browser, async (staff) => {
      const days = weekly.map(({ past_midnight: _past, ...day }) => day);
      expect((await call(staff, 'PUT', '/venue/hours', { days })).status).toBe(200);
    });
  });
}
