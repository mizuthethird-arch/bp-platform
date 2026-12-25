import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';
import { openConsole } from './helpers/console.ts';
import { keepBarOpen } from './helpers/open-all-day.ts';
import { clearTickets, printedTickets, setPrinterState } from './helpers/printer-sim.ts';

test.afterEach(closeContexts);

keepBarOpen();

const PASSWORD = 'Str0ng!Pass#1';
const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];

interface Answer {
  status: number;
  body: Record<string, any>;
}

interface Dish {
  id: string;
  name: string;
  is_available: boolean;
  variants: { id: string; name: string; price_cents: number }[];
  modifier_groups: { id: string; name: string; modifiers: { id: string; name: string }[] }[];
}

interface Carta {
  owner: Page;
  dish: Dish;
  bundle: { id: string; name: string; courses: { options: { id: string; name: string }[] }[] };
}

/** Calls the API from the page with its cookies, the CSRF token and a fresh Idempotency-Key. */
function api(page: Page, method: string, path: string, body?: object): Promise<Answer> {
  return page.evaluate(
    async ([verb, url, json, idempotency]) => {
      const csrf = () => document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      if (csrf() === '') await fetch('/api/v1/staff/auth/csrf');
      const response = await fetch(`/api/v1${url}`, {
        method: verb,
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf(), 'Idempotency-Key': idempotency },
        body: json || null,
      });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    [method, path, body ? JSON.stringify(body) : '', randomUUID()] as const,
  );
}

async function signedIn(browser: Browser, email: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/api/v1/menu');
  const login = await api(page, 'POST', '/staff/auth/login', { email, password: PASSWORD, remember_device: false });
  expect(login.status).toBe(200);
  return page;
}

async function menuOf(page: Page): Promise<{ dishes: Dish[]; bundles: Carta['bundle'][] }> {
  const { body } = await api(page, 'GET', '/menu');
  const categories = body['categories'] as { items: Dish[] }[];
  return { dishes: categories.flatMap((category) => category.items), bundles: body['bundles'] };
}

/** Ordering copies the carta from the product.updated events, so a new choice takes a moment to be accepted. */
async function orderingKnows(browser: Browser, items: object[]): Promise<void> {
  const guest = await (await browser.newContext()).newPage();
  await guest.goto('/api/v1/menu');
  const quote = async () => (await api(guest, 'POST', '/orders/quote', { items, pickup: 'asap' })).status;
  await expect.poll(quote, { timeout: 15_000 }).toBe(200);
}

/** Runs with a sauce on one dish and a combo served all day, and takes both off the carta at the end. */
async function withChoices(browser: Browser, run: (carta: Carta) => Promise<void>): Promise<void> {
  const owner = await signedIn(browser, 'encargado@example.com');
  const plain = (await menuOf(owner)).dishes.find((dish) => dish.is_available && dish.modifier_groups.length === 0);
  if (plain === undefined) throw new Error('the seeded menu has no available dish');
  const variant = plain.variants[0]?.id;
  const sauce = {
    name: 'Salsa',
    min_choices: 1,
    max_choices: 1,
    modifiers: [
      { name: 'Dulce', price_delta_cents: 0 },
      { name: 'Picante', price_delta_cents: 50 },
    ],
  };
  const combo = {
    name: `Menú ${randomUUID().slice(0, 8)}`,
    price_cents: 1350,
    days: EVERY_DAY,
    starts_at: '00:00',
    ends_at: '23:59',
    courses: [{ name: 'Primero', options: [{ variant_id: variant, price_delta_cents: 0 }] }],
  };
  const saved = await api(owner, 'PUT', `/products/${plain.id}/modifiers`, { groups: [sauce] });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  const created = await api(owner, 'POST', '/bundles', combo);
  try {
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    const { dishes, bundles } = await menuOf(owner);
    const dish = dishes.find((item) => item.id === plain.id);
    const bundle = bundles.find((item) => item.name === combo.name);
    if (dish === undefined || bundle === undefined) throw new Error('the menu has no dish or combo with choices');
    await orderingKnows(browser, [
      { variant_id: variant, qty: 1, modifiers: [optionId(dish, 'Dulce')] },
      { variant_id: bundle.id, qty: 1, modifiers: [bundle.courses[0]?.options[0]?.id] },
    ]);
    await run({ owner, dish, bundle });
  } finally {
    expect((await api(owner, 'PUT', `/products/${plain.id}/modifiers`, { groups: [] })).status).toBe(200);
    if (created.status === 200) {
      const hidden = await api(owner, 'PUT', `/bundles/${created.body['id']}`, { ...combo, is_active: false });
      expect(hidden.status).toBe(200);
    }
  }
}

interface Ticket {
  id: string;
  total_cents: number;
  lines: { id: string; note: string | null; modifiers: { name: string }[] }[];
}

async function ticketOf(floor: Page, id: string): Promise<Ticket | undefined> {
  const { body } = await api(floor, 'GET', '/staff/orders');
  return (body['tickets'] as Ticket[]).find((ticket) => ticket.id === id);
}

/** Serves every line and closes the ticket, so it does not stay open for the next tests. */
async function closeTicket(floor: Page, id: string): Promise<void> {
  for (const line of (await ticketOf(floor, id))?.lines ?? [])
    expect((await api(floor, 'POST', `/orders/${id}/items/${line.id}/served`)).status).toBe(200);
  expect((await api(floor, 'POST', `/orders/${id}/status`, { to: 'paid' })).status).toBe(200);
}

const optionId = (dish: Dish, name: string) =>
  String(dish.modifier_groups[0]?.modifiers.find((modifier) => modifier.name === name)?.id);

test.beforeEach(async () => {
  test.setTimeout(90_000);
  await setPrinterState('kitchen', 'online');
  await clearTickets();
});

test('the waiter orders a dish with its choice and a combo, and the console and the comanda show them', async ({
  browser,
}) => {
  await withChoices(browser, async ({ owner, dish, bundle }) => {
    const floor = await signedIn(browser, 'sala@example.com');
    const opened = await api(floor, 'POST', '/staff/orders', { channel: 'bar' });
    expect(opened.status, JSON.stringify(opened.body)).toBe(201);
    const { id, number } = opened.body as { id: string; number: string };
    const [variant] = dish.variants;
    const added = await api(floor, 'POST', `/orders/${id}/items`, {
      items: [
        { variant_id: variant?.id, qty: 1, note: 'sin sal', modifiers: [optionId(dish, 'Picante')] },
        { variant_id: bundle.id, qty: 1, modifiers: [bundle.courses[0]?.options[0]?.id] },
      ],
    });
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    expect(added.body['total_cents']).toBe(Number(variant?.price_cents) + 50 + 1350);

    const board = await signedIn(browser, 'encargado@example.com');
    await openConsole(board);
    expect((await api(floor, 'POST', `/orders/${id}/send-to-kitchen`)).status).toBe(200);
    const ticket = board.getByRole('article').filter({ hasText: bundle.name });
    await expect(ticket.getByText('+ Picante')).toBeVisible({ timeout: 15_000 });

    const comanda = async () =>
      (await printedTickets('kitchen')).find((printed) => printed.text.split('\n').includes(`Cuenta ${number}`))?.text;
    await expect.poll(comanda, { timeout: 15_000, intervals: [250] }).toBeDefined();
    const printed = (await comanda()) ?? '';
    expect(printed).toMatch(/\+ Picante\n\s+> sin sal/);
    expect(printed).toContain(bundle.name);

    expect((await api(owner, 'PUT', `/products/${dish.id}/modifiers`, { groups: [] })).status).toBe(200);
    const kept = await ticketOf(floor, id);
    expect(kept?.total_cents).toBe(added.body['total_cents']);
    expect(kept?.lines.find((line) => line.note === 'sin sal')?.modifiers).toMatchObject([{ name: 'Picante' }]);

    await closeTicket(floor, id);
  });
});

test('an order without its choices, or with an unknown one, is refused', async ({ browser, page }) => {
  await withChoices(browser, async ({ dish, bundle }) => {
    await page.goto('/api/v1/menu');
    const quote = async (variant: string | undefined, modifiers: string[]) => {
      const items = [{ variant_id: variant, qty: 1, modifiers }];
      const { status, body } = await api(page, 'POST', '/orders/quote', { items, pickup: 'asap' });
      return [status, body['error']?.code];
    };
    const variant = dish.variants[0]?.id;
    expect(await quote(variant, [])).toEqual([409, 'modifier_choices']);
    expect(await quote(variant, [optionId(dish, 'Dulce'), optionId(dish, 'Picante')])).toEqual([409, 'modifier_choices']);
    expect(await quote(variant, [randomUUID()])).toEqual([409, 'modifier_unavailable']);
    expect(await quote(bundle.id, [])).toEqual([409, 'modifier_choices']);
  });
});

test('the panel lists the groups and the combos, and asks for the choices when taking an order', async ({ browser }) => {
  await withChoices(browser, async ({ owner, dish, bundle }) => {
    await owner.goto('/dashboard/carta');
    await owner.getByRole('tab', { name: 'Modificadores' }).click();
    await expect(owner.getByRole('button', { name: new RegExp(`^Salsa.*${dish.name}`) })).toBeVisible();
    await owner.getByRole('tab', { name: 'Menús y combos' }).click();
    await expect(owner.getByRole('switch', { name: `Activar ${bundle.name}` })).toBeChecked();

    const floor = await signedIn(browser, 'sala@example.com');
    const opened = await api(floor, 'POST', '/staff/orders', { channel: 'bar' });
    const number = String(opened.body['number']);
    await floor.goto('/tomar-pedido');
    await floor.getByRole('button', { name: `Ver cuenta #${number}` }).click();
    await floor.getByRole('button', { name: 'Menús y combos' }).click();
    await floor.getByRole('button', { name: `Añadir ${bundle.name}` }).click();
    const choices = floor.getByRole('region', { name: `Elige: ${bundle.name}` });
    const add = choices.getByRole('button', { name: 'Añadir a la cuenta' });
    await expect(add).toBeDisabled();
    await choices.getByRole('radio').first().check();
    await add.click();
    await expect(choices).toBeHidden();
    const lines = floor.getByRole('list', { name: 'Líneas de la cuenta' });
    await expect(lines.getByText(`+ ${bundle.courses[0]?.options[0]?.name}`)).toBeVisible();
    const id = String(opened.body['id']);
    expect((await api(floor, 'POST', `/orders/${id}/send-to-kitchen`)).status).toBe(200);
    await closeTicket(floor, id);
  });
});

test('a guest and a kitchen account cannot change modifiers or combos', async ({ browser, page }) => {
  await page.goto('/api/v1/menu');
  const kitchen = await signedIn(browser, 'cocina@example.com');
  for (const [method, path] of [
    ['GET', '/admin/modifier-groups'],
    ['GET', '/admin/bundles'],
    ['POST', '/bundles'],
  ] as const) {
    const body = method === 'POST' ? {} : undefined;
    expect((await api(page, method, path, body)).status).toBe(401);
    expect((await api(kitchen, method, path, body)).status).toBe(403);
  }
});

test('a new combo and the allergens of a new option reach the public carta without building it again', async ({ browser }) => {
  const PUBLIC = 'https://public.bp.localhost';
  await withChoices(browser, async ({ owner, dish }) => {
    const groups = [
      {
        name: 'Extra',
        min_choices: 0,
        max_choices: 1,
        modifiers: [{ name: 'Con queso', price_delta_cents: 100, allergens: [{ code: 'leche', may_contain: false }] }],
      },
    ];
    const saved = await api(owner, 'PUT', `/products/${dish.id}/modifiers`, { groups });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const name = `Menú de Nadal ${randomUUID().slice(0, 8)}`;
    const combo = {
      name,
      price_cents: 2500,
      days: EVERY_DAY,
      starts_at: '00:00',
      ends_at: '23:59',
      starts_on: '2020-01-01',
      ends_on: '2099-12-31',
      translations: { en: { name: `${name} EN`, courses: ['Starter'] } },
      courses: [{ name: 'Primero', options: [{ variant_id: dish.variants[0]?.id, price_delta_cents: 0 }] }],
    };
    const created = await api(owner, 'POST', '/bundles', combo);
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    try {
      const guest = await (await browser.newContext()).newPage();
      await guest.goto(`${PUBLIC}/carta`);
      await expect(guest.locator('[data-bundle]').filter({ hasText: name })).toContainText('Del 1 ene al 31 dic');
      await expect(guest.locator(`[data-dish="${dish.id}"] [data-allergens~="leche"]`).first()).toBeAttached();
      await guest.goto(`${PUBLIC}/en/carta`);
      const translated = guest.locator('[data-bundle]').filter({ hasText: `${name} EN` });
      await expect(translated).toContainText('Starter');
      await expect(translated).toContainText('From 1 Jan to 31 Dec');
    } finally {
      const hidden = await api(owner, 'PUT', `/bundles/${created.body['id']}`, { ...combo, is_active: false });
      expect(hidden.status).toBe(200);
    }
  });
});
