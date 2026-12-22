import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';
const OWNER = 'encargado@example.com';
const FLOOR = 'sala@example.com';
const OWNER_PIN = '4321';
const WRONG_PIN = '9753';
const ENTRIES = '/timeclock/entries';

interface Answer {
  status: number;
  type: string;
  text: string;
  body: Record<string, any>;
}

interface Entry {
  id: string;
  staff_id: string;
  staff_name: string;
  clock_in_at: string;
  clock_out_at: string | null;
  corrects_id: string | null;
  superseded: boolean;
}

/** Calls the API from the page with its cookies, the CSRF token and a fresh Idempotency-Key. */
async function api(page: Page, method: string, path: string, body?: object): Promise<Answer> {
  const answer = await page.evaluate(
    async ([verb, url, json, idempotency]) => {
      const csrf = () => document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      if (csrf() === '') await fetch('/api/v1/staff/auth/csrf');
      const response = await fetch(`/api/v1${url}`, {
        method: verb,
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf(), 'Idempotency-Key': idempotency },
        body: json || null,
      });
      return { status: response.status, type: response.headers.get('Content-Type') ?? '', text: await response.text() };
    },
    [method, path, body ? JSON.stringify(body) : '', randomUUID()] as const,
  );
  return { ...answer, body: answer.type.includes('json') ? JSON.parse(answer.text) : {} };
}

async function visitor(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/api/v1/menu');
  return page;
}

async function signedIn(browser: Browser, email: string): Promise<Page> {
  const page = await visitor(browser);
  expect((await api(page, 'POST', '/staff/auth/login', { email, password: PASSWORD, remember_device: false })).status).toBe(200);
  return page;
}

const outcome = (answer: Answer) => [answer.status, answer.body['error']?.['code']];
const staffIdOf = async (page: Page) => String((await api(page, 'GET', '/staff/auth/me')).body['staff_id']);

/** The Madrid wall clock of an instant: "2026-12-22 20:00". */
const madrid = (iso: string) => new Date(iso).toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).slice(0, 16);

const entriesOf = async (page: Page, query: string) => {
  const list = await api(page, 'GET', `${ENTRIES}?${query}`);
  expect(list.status, list.text).toBe(200);
  return list.body['items'] as Entry[];
};

/** Closes the open entry a body stands for; having none is fine. */
async function leaveClockedOut(owner: Page, body: object): Promise<void> {
  const closed = await api(owner, 'POST', '/timeclock/clock-out', body);
  expect([200, 409], closed.text).toContain(closed.status);
}

/** Runs with the owner signed in and clocked out, and leaves the owner clocked out. */
async function withOwner(browser: Browser, run: (owner: Page) => Promise<void>): Promise<void> {
  const owner = await signedIn(browser, OWNER);
  await leaveClockedOut(owner, { pin: OWNER_PIN });
  try {
    await run(owner);
  } finally {
    await leaveClockedOut(owner, { pin: OWNER_PIN });
  }
}

/** Clocks the owner in and out, and answers the closed entry. */
async function ownerShift(owner: Page): Promise<Entry> {
  const opened = await api(owner, 'POST', '/timeclock/clock-in', { pin: OWNER_PIN });
  expect(opened.status, opened.text).toBe(201);
  const closed = await api(owner, 'POST', '/timeclock/clock-out', { pin: OWNER_PIN });
  expect(closed.status, closed.text).toBe(200);
  expect(closed.body['id']).toBe(opened.body['id']);
  return closed.body as Entry;
}

test('the owner clocks in and out in the panel with the PIN, and a wrong PIN is refused', async ({ browser }) => {
  await withOwner(browser, async (owner) => {
    const send = async (action: string, pin: string) => {
      const dialog = owner.getByRole('dialog');
      if (!(await dialog.isVisible())) await owner.getByRole('button', { name: action }).click();
      await dialog.getByLabel('PIN').fill(pin);
      await dialog.getByRole('button', { name: action }).click();
    };
    await owner.goto('/mi-jornada');
    await expect(owner.getByText('Sin fichar', { exact: true })).toBeVisible();

    await send('Fichar entrada', WRONG_PIN);
    await expect(owner.getByRole('dialog').getByRole('alert')).toContainText('PIN incorrecto.');
    await expect(owner.getByRole('dialog').getByLabel('PIN')).toHaveValue('');
    await expect(owner).toHaveURL(/\/mi-jornada$/);

    await send('Fichar entrada', OWNER_PIN);
    await expect(owner.getByText(/^Fichada desde \d{2}:\d{2}$/)).toBeVisible();
    expect(outcome(await api(owner, 'POST', '/timeclock/clock-in', { pin: OWNER_PIN }))).toEqual([409, 'already_clocked_in']);

    await send('Fichar salida', OWNER_PIN);
    await expect(owner.getByText('Sin fichar', { exact: true })).toBeVisible();
    expect(outcome(await api(owner, 'POST', '/timeclock/clock-out', { pin: OWNER_PIN }))).toEqual([409, 'not_clocked_in']);
  });
});

test('a wrong PIN writes no entry', async ({ browser }) => {
  await withOwner(browser, async (owner) => {
    const month = madrid(new Date().toISOString()).slice(0, 7);
    const query = `month=${month}&staff_id=${await staffIdOf(owner)}`;
    const before = await entriesOf(owner, query);
    const refused = await api(owner, 'POST', '/timeclock/clock-in', { pin: WRONG_PIN });
    expect(outcome(refused)).toEqual([401, 'wrong_pin']);
    expect(refused.body['error']['attempts_left']).toBeGreaterThan(0);
    expect(refused.text).not.toContain(WRONG_PIN);
    expect(await entriesOf(owner, query)).toEqual(before);
  });
});

test('a correction keeps the original, and the files of the month hold both', async ({ browser }) => {
  await withOwner(browser, async (owner) => {
    const original = await ownerShift(owner);
    const reason = `Corrección e2e ${randomUUID().slice(0, 8)}`;
    const earlier = new Date(Date.parse(original.clock_in_at) - 60_000).toISOString();
    const path = `${ENTRIES}/${original.id}`;
    expect((await api(owner, 'PATCH', path, { clock_in_at: earlier })).status).toBe(400);
    const corrected = await api(owner, 'PATCH', path, { clock_in_at: earlier, reason });
    expect(corrected.status, corrected.text).toBe(200);
    expect(corrected.body).toMatchObject({ corrects_id: original.id, clock_in_at: earlier, edit_reason: reason, method: 'owner', superseded: false });
    expect(outcome(await api(owner, 'PATCH', path, { clock_in_at: earlier, reason }))).toEqual([409, 'entry_superseded']);

    const month = madrid(original.clock_in_at).slice(0, 7);
    const kept = (await entriesOf(owner, `month=${month}`)).find((entry) => entry.id === original.id);
    expect(kept).toEqual({ ...original, superseded: true });

    const csv = await api(owner, 'GET', `${ENTRIES}?month=${month}&format=csv`);
    expect(csv.status).toBe(200);
    expect(csv.type).toContain('text/csv');
    const rows = csv.text.split('\r\n').filter((row) => row.startsWith(`${original.staff_name},`));
    expect(rows.filter((row) => row.includes(reason) && row.includes(original.id))).toHaveLength(1);
    expect(rows.some((row) => row.includes(madrid(original.clock_in_at)) && row.includes('sustituido'))).toBe(true);

    const pdf = await api(owner, 'GET', `${ENTRIES}?month=${month}&format=pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.type).toContain('application/pdf');
    expect(pdf.text.startsWith('%PDF-')).toBe(true);

    await owner.goto('/turnos');
    const table = owner.getByRole('table', { name: 'Registro de jornada' });
    await expect(table.getByRole('row').filter({ hasText: reason })).toContainText('Corregido');
    await expect(table.getByRole('row').filter({ hasText: 'Sustituido' }).first()).toBeVisible();
  });
});

test('floor staff see their own entries only and cannot correct or clock in for others', async ({ browser }) => {
  await withOwner(browser, async (owner) => {
    const ownerEntry = await ownerShift(owner);
    const floor = await signedIn(browser, FLOOR);
    const floorId = await staffIdOf(floor);
    const forFloor = { staff_id: floorId, reason: 'La tablet estaba sin batería' };
    await leaveClockedOut(owner, forFloor);
    try {
      const opened = await api(owner, 'POST', '/timeclock/clock-in', forFloor);
      expect(opened.status, opened.text).toBe(201);
      expect(opened.body).toMatchObject({ staff_id: floorId, method: 'owner', edited_by: ownerEntry.staff_id });

      const month = madrid(String(opened.body['clock_in_at'])).slice(0, 7);
      const list = await api(floor, 'GET', `${ENTRIES}?month=${month}`);
      expect(list.status).toBe(200);
      const items = list.body['items'] as Entry[];
      expect(items.map((entry) => entry.id)).toContain(opened.body['id']);
      expect(new Set(items.map((entry) => entry.staff_id))).toEqual(new Set([floorId]));
      expect(list.body['people']).toEqual([]);

      const others = `${ENTRIES}?month=${month}&staff_id=${ownerEntry.staff_id}`;
      expect((await api(floor, 'GET', others)).status).toBe(403);
      expect((await api(floor, 'GET', `${others}&format=csv`)).status).toBe(403);
      const correction = { clock_in_at: ownerEntry.clock_in_at, reason: 'No es mío' };
      expect((await api(floor, 'PATCH', `${ENTRIES}/${ownerEntry.id}`, correction)).status).toBe(403);
      const forOwner = { staff_id: ownerEntry.staff_id, reason: 'No puedo hacerlo' };
      expect((await api(floor, 'POST', '/timeclock/clock-in', forOwner)).status).toBe(403);
      expect((await api(floor, 'POST', '/timeclock/clock-out', forOwner)).status).toBe(403);

      await floor.goto('/turnos');
      await expect(floor.getByRole('heading', { name: 'Sin acceso' })).toBeVisible();
    } finally {
      await leaveClockedOut(owner, forFloor);
    }
  });
});

test('a visitor without a session cannot read or use the time clock', async ({ browser }) => {
  const guest = await visitor(browser);
  const month = madrid(new Date().toISOString()).slice(0, 7);
  expect((await api(guest, 'GET', `${ENTRIES}?month=${month}`)).status).toBe(401);
  expect((await api(guest, 'POST', '/timeclock/clock-in', { pin: OWNER_PIN })).status).toBe(401);
});
