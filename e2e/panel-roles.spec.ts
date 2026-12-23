import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = 'Str0ng!Pass#1';

/** The permissions that open each protected page; an empty list opens it to every signed-in visitor. */
const NEEDS: Record<string, string[]> = {
  '/dashboard': [],
  '/dashboard/carta': ['catalog.manage'],
  '/dashboard/horario': ['hours.manage'],
  '/console': ['orders.view'],
  '/staff/pin/new': [],
  '/switch': [],
  '/ajustes/dispositivos': ['staff.manage', 'settings.manage'],
  '/ajustes/equipo': ['staff.manage', 'settings.manage'],
  '/ajustes/roles': ['staff.manage', 'settings.manage'],
  '/ajustes/bar': ['settings.manage'],
  '/ajustes/pedidos': ['settings.manage'],
  '/ajustes/auditoria': ['staff.manage', 'settings.manage'],
  '/contenido/agenda': ['content.manage'],
  '/contenido/historia': ['content.manage'],
  '/contenido/anuncios': ['content.manage'],
  '/clientes': ['customers.view'],
  '/informes': ['reports.view'],
  '/informes/cierre': ['reports.view'],
  '/pedidos': ['orders.view'],
  '/stock': ['stock.adjust', 'stock.manage'],
  '/tomar-pedido': ['orders.take'],
  '/turnos/cuadrante': ['schedule.manage'],
  '/turnos/propinas': ['schedule.manage'],
  '/ajustes/seguridad': ['staff.manage', 'settings.manage'],
  '/ajustes/alertas': ['settings.manage'],
  '/ajustes/impresoras': ['hardware.manage'],
  '/cocina': ['orders.view'],
  '/crecimiento/promos': ['growth.manage'],
  '/crecimiento/opiniones': ['reports.view'],
};
const ALL_PAGES = Object.keys(NEEDS);

/** Each test visits every page, so it gets more than the default 30 seconds. */
test.setTimeout(180_000);

/** The sidebar links and the permissions that show each one. */
const LINKS: Record<string, string[]> = {
  Resumen: [],
  Pedidos: ['orders.view'],
  'Carta y productos': ['catalog.manage'],
  Stock: ['stock.adjust', 'stock.manage'],
  'Horario y pedidos': ['hours.manage'],
  Clientes: ['customers.view'],
  Informes: ['reports.view'],
  'Datos del bar': ['settings.manage'],
  'Personal y ajustes': ['staff.manage', 'settings.manage'],
  Agenda: ['content.manage'],
  'Página Historia': ['content.manage'],
  Anuncios: ['content.manage'],
  'Consola en vivo': ['orders.view'],
  'Pantalla de cocina': ['orders.view'],
  Crecimiento: ['growth.manage'],
  Notificaciones: ['settings.manage'],
  Hardware: ['hardware.manage'],
  'Tomar pedido (móvil)': ['orders.take'],
};

const ROLES = [
  { role: 'owner', email: 'encargado@example.com' },
  { role: 'floor', email: 'sala@example.com' },
  { role: 'kitchen', email: 'cocina@example.com' },
];

function holds(needed: string[], held: string[]): boolean {
  return needed.length === 0 || needed.some((key) => held.includes(key));
}

/** A new browser signed in through the API, as the panel does after its sign-in screen. */
async function signedIn(browser: Browser, email: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/');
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
  return page;
}

/** The permissions the API reports for the signed-in visitor. */
async function permissionsOf(page: Page): Promise<string[]> {
  const me = await page.evaluate(() => fetch('/api/v1/staff/auth/me').then((response) => response.json()));
  return me.permissions as string[];
}

test('a visitor without a session is sent to the login from every protected page', async ({ page }) => {
  const stayed: string[] = [];
  for (const path of ALL_PAGES) {
    await page.goto(path);
    await page.waitForURL(/\/login/, { timeout: 8000 }).catch(() => stayed.push(path));
  }
  expect(stayed).toEqual([]);
});

for (const { role, email } of ROLES) {
  test.describe(`the ${role} role`, () => {
    test('opens the pages its permissions allow and is refused the rest', async ({ browser }) => {
      const page = await signedIn(browser, email);
      const held = await permissionsOf(page);
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      const wrong: string[] = [];
      for (const path of ALL_PAGES) {
        await page.goto(path);
        await expect(page.locator('main').first()).toBeVisible();
        const refused = await page.getByRole('heading', { name: 'Sin acceso' }).isVisible();
        if (refused === holds(NEEDS[path], held)) wrong.push(`${path} refused=${String(refused)}`);
      }
      expect(wrong).toEqual([]);
      expect(errors).toEqual([]);
    });

    test('shows only the sidebar links its permissions allow', async ({ browser }) => {
      const page = await signedIn(browser, email);
      const held = await permissionsOf(page);
      await page.goto('/dashboard');
      await expect(page.getByRole('navigation', { name: 'Principal' })).toBeVisible();
      for (const [label, needed] of Object.entries(LINKS)) {
        const link = page.getByRole('link', { name: new RegExp(`^${label.replace(/[()]/g, '\\$&')}`) });
        if (holds(needed, held)) await expect(link.first()).toBeVisible();
        else await expect(link).toHaveCount(0);
      }
    });
  });
}

test('the owner holds every permission and opens every page', async ({ browser }) => {
  const page = await signedIn(browser, 'encargado@example.com');
  const held = await permissionsOf(page);
  for (const path of ALL_PAGES) expect(holds(NEEDS[path], held), path).toBe(true);
});

test('the refused page offers the way back to the summary', async ({ browser }) => {
  const page = await signedIn(browser, 'cocina@example.com');
  const held = await permissionsOf(page);
  const refusedPage = ALL_PAGES.find((path) => !holds(NEEDS[path], held));
  test.skip(refusedPage === undefined, 'the kitchen role holds every permission');
  await page.goto(refusedPage ?? '/');
  await expect(page.getByText('Tu rol no puede abrir esta página.')).toBeVisible();
  await page.getByRole('link', { name: 'Volver al resumen' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});
