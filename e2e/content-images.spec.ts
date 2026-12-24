import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function signedIn(browser: Browser, email: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/api/v1/menu');
  const status = await page.evaluate(
    async ([body]) => {
      await fetch('/api/v1/staff/auth/csrf');
      const csrf = document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      const headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf };
      return (await fetch('/api/v1/staff/auth/login', { method: 'POST', headers, body })).status;
    },
    [JSON.stringify({ email, password: PASSWORD })],
  );
  expect(status).toBe(200);
  return page;
}

/** Calls the API with the page's session, as the panel does. */
function api(page: Page, method: string, path: string, body?: object) {
  return page.evaluate(
    async ([verb, url, json]) => {
      const csrf = document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      const response = await fetch(url, {
        method: verb,
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
        body: json || undefined,
      });
      return { status: response.status, body: await response.json().catch(() => null) };
    },
    [method, `/api/v1${path}`, body ? JSON.stringify(body) : ''] as const,
  );
}

/** Reads a path as the browser does, and answers the status and content type. */
function read(page: Page, path: string) {
  return page.evaluate(async (url) => {
    const response = await fetch(url);
    return { status: response.status, type: response.headers.get('content-type') ?? '' };
  }, path);
}

/** Puts the bytes where the signed URL points, as the browser does, and answers the status. */
function putTo(page: Page, url: string, base64: string) {
  return page.evaluate(
    async ([target, data]) => {
      const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
      return (await fetch(target, { method: 'PUT', headers: { 'Content-Type': 'image/png' }, body: bytes })).status;
    },
    [url, base64] as const,
  );
}

test('the owner uploads an event image, uses it in an event and the public agenda shows it', async ({ browser }) => {
  const page = await signedIn(browser, 'encargado@example.com');
  await page.goto('/console');

  const ticket = await api(page, 'POST', '/media/uploads', { content_type: 'image/png', bytes: 70 });
  expect(ticket.status).toBe(200);
  expect(ticket.body.upload_url).toMatch(/^\/bp-media\//);
  expect((await read(page, ticket.body.upload_url)).type).not.toContain('image');
  expect(await putTo(page, ticket.body.upload_url, PNG)).toBe(200);

  const image = await api(page, 'POST', `/media/uploads/${ticket.body.media_id}/confirm`);
  expect(image.status).toBe(200);
  expect(image.body.url).toBe(`/media/content/${ticket.body.media_id}/1600.webp`);

  const served = await read(page, image.body.url);
  expect(served.status).toBe(200);
  expect(served.type).toContain('image/webp');
  expect((await read(page, `/media/content/${ticket.body.media_id}/original`)).status).toBe(404);

  const created = await api(page, 'POST', '/events', {
    title: 'Noite de música con imaxe',
    category: 'music',
    starts_at: '2099-01-10T20:00:00.000Z',
    status: 'published',
    image_url: image.body.url,
  });
  expect(created.status).toBe(201);
  const events = (await api(page, 'GET', '/events')).body as { items: { id: string; image_url: string | null }[] };
  expect(events.items.find((event) => event.id === created.body.id)?.image_url).toBe(image.body.url);
  expect((await api(page, 'DELETE', `/events/${created.body.id}`)).status).toBe(204);
});

test('a visitor and a staff member without content.manage cannot ask for an upload', async ({ browser }) => {
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto('/api/v1/menu');
  await visitor.evaluate(() => fetch('/api/v1/staff/auth/csrf'));
  expect((await api(visitor, 'POST', '/media/uploads', { content_type: 'image/png', bytes: 70 })).status).toBe(401);

  const floor = await signedIn(browser, 'sala@example.com');
  expect((await api(floor, 'POST', '/media/uploads', { content_type: 'image/png', bytes: 70 })).status).toBe(403);
});

test('a file that is not an image is refused when confirmed', async ({ browser }) => {
  const page = await signedIn(browser, 'encargado@example.com');
  await page.goto('/console');
  const ticket = await api(page, 'POST', '/media/uploads', { content_type: 'image/png', bytes: 21 });
  expect(await putTo(page, ticket.body.upload_url, btoa('this is not a picture'))).toBe(200);
  const refused = await api(page, 'POST', `/media/uploads/${ticket.body.media_id}/confirm`);
  expect(refused.status).toBe(422);
});
