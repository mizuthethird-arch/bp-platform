import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';
const PUBLIC = 'https://public.bp.localhost';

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

const switchOf = (panel: Page, text: string) => panel.getByRole('switch', { name: `Visible en la web: ${text}`, exact: true });

async function createAnnouncement(panel: Page, es: string, gl: string, active: boolean): Promise<void> {
  const form = panel.getByRole('form', { name: 'Nuevo anuncio' });
  await form.getByLabel('Texto en español').fill(es);
  await form.getByLabel('Texto en galego').fill(gl);
  await form.getByLabel('Mostrar ya en la web').setChecked(active);
  await form.getByRole('button', { name: 'Crear anuncio' }).click();
  await expect(switchOf(panel, es)).toBeChecked({ checked: active });
}

/** Loads a page and answers the Spanish texts of the announcements it read. */
async function textsReadBy(page: Page, load: () => Promise<unknown>): Promise<string[]> {
  const [response] = await Promise.all([
    page.waitForResponse((answer) => new URL(answer.url()).pathname === '/api/v1/announcements'),
    load(),
  ]);
  expect(response.status()).toBe(200);
  const { items } = (await response.json()) as { items: { text_es: string }[] };
  return items.map((item) => item.text_es);
}

async function deleteAnnouncements(panel: Page, stamp: string): Promise<void> {
  const { status, body } = await api(panel, 'GET', '/content/announcements');
  expect(status).toBe(200);
  const created = (body['items'] as { id: string; text_es: string }[]).filter((item) => item.text_es.includes(stamp));
  for (const { id } of created) expect((await api(panel, 'DELETE', `/announcements/${id}`)).status).toBe(204);
}

test('an announcement shows on the home page in both languages only while it is switched on', async ({ browser }) => {
  const panel = await owner(browser);
  const page = await visitor(browser);
  const stamp = String(Date.now());
  const shown = { es: `Hoy hay pulpo ${stamp}`, gl: `Hoxe hai polbo ${stamp}` };
  const hidden = { es: `Cerramos el lunes ${stamp}`, gl: `Pechamos o luns ${stamp}` };
  try {
    await panel.goto('/contenido/anuncios');
    await createAnnouncement(panel, hidden.es, hidden.gl, false);
    await createAnnouncement(panel, shown.es, shown.gl, true);

    const live = await textsReadBy(page, () => page.goto('/'));
    expect(live).toContain(shown.es);
    expect(live).not.toContain(hidden.es);
    await expect(page.getByText(shown.es)).toBeVisible();
    await expect(page.getByText(hidden.es)).toHaveCount(0);

    await textsReadBy(page, () => page.goto('/gl/'));
    await expect(page.getByText(shown.gl)).toBeVisible();
    await expect(page.getByText(shown.es)).toHaveCount(0);
    await expect(page.getByText(hidden.gl)).toHaveCount(0);

    await switchOf(panel, shown.es).click();
    await expect(switchOf(panel, shown.es)).not.toBeChecked();
    await textsReadBy(page, () => page.goto('/'));
    expect(await textsReadBy(page, () => page.reload())).not.toContain(shown.es);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText(shown.es)).toHaveCount(0);
  } finally {
    await deleteAnnouncements(panel, stamp);
  }
});

test('an archived announcement leaves the web and stays in the archive of the panel', async ({ browser }) => {
  const panel = await owner(browser);
  const page = await visitor(browser);
  const text = `Fiesta de la vendimia ${Date.now()}`;
  await panel.goto('/contenido/anuncios');
  await createAnnouncement(panel, text, `Gl ${text}`, true);
  expect(await textsReadBy(page, () => page.goto('/'))).toContain(text);

  await panel.getByRole('button', { name: `Archivar: ${text}`, exact: true }).click();
  await panel.getByRole('button', { name: 'Archivar anuncio' }).click();
  await expect(panel.getByText('Anuncio archivado.')).toBeVisible();
  await expect(switchOf(panel, text)).toHaveCount(0);
  await panel.getByRole('button', { name: 'Ver archivados' }).first().click();
  await expect(panel.getByRole('listitem').filter({ hasText: text })).toContainText('Archivado el');

  await textsReadBy(page, () => page.goto('/'));
  expect(await textsReadBy(page, () => page.reload())).not.toContain(text);
  await expect(page.getByText(text)).toHaveCount(0);
});
