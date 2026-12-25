import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';
import { reportRun } from './helpers/jobs.ts';

test.afterEach(closeContexts);

const PUBLIC = 'https://public.bp.localhost';
const TASKS = ['Cierre del día', 'Previsión de demanda', 'Tiempo y partidos', 'Coste de los platos', 'Limpieza de fotos'];

/** Signs the owner in and opens the page of the features and the tasks. */
async function openTasks(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/api/v1/menu');
  const status = await page.evaluate(async () => {
    await fetch('/api/v1/staff/auth/csrf');
    const csrf = document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
    const headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf };
    const body = JSON.stringify({ email: 'encargado@example.com', password: 'Str0ng!Pass#1' });
    return (await fetch('/api/v1/staff/auth/login', { method: 'POST', headers, body })).status;
  });
  expect(status).toBe(200);
  await page.goto('/ajustes/funciones');
  return page;
}

const card = (page: Page) => page.getByRole('region', { name: 'Tareas programadas', exact: true });
const task = (page: Page, name: string) => card(page).getByRole('row').filter({ hasText: name });

/** The jobs of the scheduler with their times, as [name, "HH:MM"]. */
function crontabTimes(): Record<string, string> {
  const lines = readFileSync('scheduler/crontab', 'utf8').split('\n').filter((line) => line.trim() !== '');
  return Object.fromEntries(
    lines.map((line) => {
      const [minute = '', hour = ''] = line.split(' ');
      const name = line.match(/run-job\.ts \S+ (\S+)$/)?.[1] ?? line.match(/run-(\S+)\.ts$/)?.[1] ?? line;
      return [name, `${hour.padStart(2, '0')}:${minute.padStart(2, '0')}`];
    }),
  );
}

test('the list of tasks needs a session', async ({ page }) => {
  await page.goto('/api/v1/menu');
  expect(await page.evaluate(async () => (await fetch('/api/v1/jobs')).status)).toBe(401);
});

test('the owner sees the five tasks, at the times of the scheduler', async ({ browser }) => {
  const page = await openTasks(browser);
  await expect(page.getByRole('heading', { level: 1, name: 'Funciones y tareas' })).toBeVisible();
  for (const name of TASKS) await expect(task(page, name)).toBeVisible();
  await page.screenshot({ path: 'e2e/artifacts/scheduled-tasks.png', fullPage: true });

  const { items } = await page.evaluate(async () => (await fetch('/api/v1/jobs')).json());
  const times = Object.fromEntries(items.map((job: { name: string; runs_at: string }) => [job.name, job.runs_at]));
  expect(times).toEqual(crontabTimes());
});

test('a run that failed shows Falló, and the next good one Correcta', async ({ browser }) => {
  expect(await reportRun('cleanup-unconfirmed-photos', 'failed')).toBe(204);
  const page = await openTasks(browser);
  await expect(task(page, 'Limpieza de fotos').getByText('Falló')).toBeVisible();

  expect(await reportRun('cleanup-unconfirmed-photos', 'done')).toBe(204);
  await page.reload();
  await expect(task(page, 'Limpieza de fotos').getByText('Correcta')).toBeVisible();
});

test('the owner closes the day by hand', async ({ browser }) => {
  const page = await openTasks(browser);
  await card(page).getByRole('button', { name: 'Ejecutar cierre del día ahora' }).click();
  await expect(card(page).getByText(/^Cierre del \d{2}\/\d{2}\/\d{4} hecho\.$/)).toBeVisible();
  await expect(task(page, 'Cierre del día').getByText('Correcta')).toBeVisible();
});

test('the reports of the scheduler do not come in through the public host', async ({ page }) => {
  await page.goto(`${PUBLIC}/carta`);
  for (const path of ['/internal/job-runs', '/api/v1/internal/job-runs']) {
    const status = await page.evaluate(async (url) => (await fetch(url, { method: 'POST' })).status, path);
    expect([404, 405], path).toContain(status);
  }
});
