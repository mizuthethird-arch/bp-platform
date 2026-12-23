import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';
const PUBLIC = 'https://public.bp.localhost';
const PAGES = ['/agenda', '/gl/agenda', '/historia', '/gl/historia'];

interface Answer {
  status: number;
  body: Record<string, any>;
}

/** Calls the API with the session of the page, as the panel does. */
function api(page: Page, method: string, path: string, body?: object): Promise<Answer> {
  return page.evaluate(
    async ([verb, url, json]) => {
      const csrf = document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      const response = await fetch(`/api/v1${url}`, {
        method: verb,
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
        body: json || undefined,
      });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    [method, path, body ? JSON.stringify(body) : ''] as const,
  );
}

async function owner(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/login');
  await page.evaluate(() => fetch('/api/v1/staff/auth/csrf'));
  expect((await api(page, 'POST', '/staff/auth/login', { email: 'encargado@example.com', password: PASSWORD })).status).toBe(200);
  return page;
}

async function visitor(browser: Browser): Promise<Page> {
  return (await browser.newContext({ baseURL: PUBLIC })).newPage();
}

const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

test('the agenda and the Historia pages are prerendered in both languages, with their alternates and no console error', async ({ browser }) => {
  const page = await visitor(browser);
  const problems: string[] = [];
  page.on('console', (message) => message.type() === 'error' && !message.text().includes('404') && problems.push(message.text()));
  for (const path of PAGES) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    expect(await response?.text(), path).toContain('<main class="pbody">');
    await expect(page.getByRole('heading', { level: 1 }), path).toBeVisible();
    await expect(page.locator('link[rel="canonical"]'), path).toHaveAttribute('href', `${PUBLIC}${path}`);
    const spanish = path.replace('/gl/', '/');
    await expect(page.locator('link[hreflang="es"]'), path).toHaveAttribute('href', `${PUBLIC}${spanish}`);
    await expect(page.locator('link[hreflang="gl"]'), path).toHaveAttribute('href', `${PUBLIC}/gl${spanish}`);
  }
  expect(problems).toEqual([]);
});

test('an event shows on the agenda and the home page as soon as it is published, and leaves when it ends', async ({ browser }) => {
  const panel = await owner(browser);
  const page = await visitor(browser);
  const title = `Noite de quiz ${String(Date.now())}`;
  const draft = await api(panel, 'POST', '/events', {
    title,
    category: 'party',
    description: 'Equipos de catro.',
    starts_at: inMinutes(-60),
    ends_at: inMinutes(60),
    location: 'Terraza',
    capacity: 40,
    status: 'draft',
  });
  expect(draft.status).toBe(201);
  const event = `/events/${String(draft.body['id'])}`;
  try {
    await page.goto('/agenda');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText(title)).toHaveCount(0);

    expect((await api(panel, 'PATCH', event, { status: 'published' })).status).toBe(200);
    await page.reload();
    const card = page.getByRole('listitem').filter({ hasText: title });
    await expect(card).toBeVisible();
    await expect(card.getByText('Equipos de catro.')).toBeVisible();
    await expect(card.getByText('Aforo: 40')).toBeVisible();
    const href = await card.getByRole('link', { name: 'Añadir al calendario' }).getAttribute('href');
    const file = await page.evaluate(async (url) => {
      const response = await fetch(url);
      return { type: response.headers.get('content-type'), text: await response.text() };
    }, String(href));
    expect(file.type).toContain('text/calendar');
    expect(file.text).toContain(`SUMMARY:${title}`);

    await page.goto('/gl/');
    const next = page.getByRole('region', { name: 'Próximo na praza' });
    await next.getByRole('link', { name: title }).click();
    await expect(page).toHaveURL(new RegExp(`/gl/agenda#evento-${String(draft.body['id'])}$`));

    expect((await api(panel, 'PATCH', event, { starts_at: inMinutes(-120), ends_at: inMinutes(-1) })).status).toBe(200);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText(title)).toHaveCount(0);
  } finally {
    await api(panel, 'DELETE', event);
  }
});

test('the agenda and the Historia pages have no accessibility violation', async ({ browser }) => {
  const page = await visitor(browser);
  for (const path of PAGES) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 }), path).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(violations.map((violation) => `${path} ${violation.id}: ${violation.nodes[0]?.html ?? ''}`)).toEqual([]);
  }
});
