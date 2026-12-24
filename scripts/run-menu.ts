import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { withOrdering } from '../e2e/helpers/ordering-db.ts';
import { allergenSheet } from './allergen-sheet.ts';
import { demoOrders, saveOrders, sellables } from './demo-orders.ts';
import { addDemoPhotos } from './demo-photos.ts';
import { ask, loadMenu, type Call } from './load-menu.ts';
import { parseMenu } from './menu-file.ts';

const REAL_MENU = 'seed/real-menu/menu.csv';
const task = process.argv[2];
const caddy = process.env.E2E_CADDY_HOST;
const browser = await chromium.launch({ args: caddy ? [`--host-resolver-rules=MAP *.localhost ${caddy}`] : [] });
const context = await browser.newContext({ baseURL: process.env.E2E_BASE_URL ?? 'https://bp.localhost', ignoreHTTPSErrors: true });
const page = await context.newPage();
const canvas = await context.newPage();
await canvas.setViewportSize({ width: 1200, height: 900 });

const call: Call = (method, path, body) =>
  page.evaluate(
    async ([verb, url, json]) => {
      const csrf = document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      const headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf };
      const response = await fetch(`/api/v1${url}`, { method: verb, headers, cache: 'no-store', body: json || null });
      return { status: response.status, body: await response.json().catch(() => null) };
    },
    [method, path, body ? JSON.stringify(body) : ''] as const,
  );

const render = async (svg: string): Promise<Buffer> => {
  await canvas.setContent(`<body style="margin:0">${svg}</body>`);
  return canvas.screenshot({ type: 'jpeg', quality: 88 });
};

const upload = (url: string, photo: Buffer): Promise<number> =>
  page.evaluate(
    async ([address, base64]) => {
      const bytes = Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0));
      return (await fetch(address, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: bytes })).status;
    },
    [url, photo.toString('base64')] as const,
  );

async function load(file: string, replace: boolean): Promise<void> {
  const { saved, archived } = await loadMenu(call, parseMenu(readFileSync(file, 'utf8')), replace);
  console.log(`${file}: ${saved} dishes saved, ${archived} archived`);
}

async function seedDemo(): Promise<void> {
  if (existsSync(REAL_MENU)) throw new Error(`${REAL_MENU} is here: the demo data is never mixed with the real menu`);
  await load('seed/demo/menu.csv', false);
  console.log(`${await addDemoPhotos({ call, render, upload }, JSON.parse(readFileSync('seed/demo/photos.json', 'utf8')))} example photos added`);
  const orders = demoOrders(new Date().toISOString().slice(0, 10), sellables(await ask(call, 'GET', '/menu')));
  const saved = await withOrdering(async (connection) => {
    await connection.beginTransaction();
    const count = await saveOrders(async (sql, values) => (await connection.query(sql, values))[0], orders);
    await connection.commit();
    return count;
  });
  console.log(`${saved} demo orders added`);
}

async function printSheet(): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  await canvas.setContent(allergenSheet(await ask(call, 'GET', '/admin/products'), today, !existsSync(REAL_MENU)));
  mkdirSync('e2e/artifacts', { recursive: true });
  const footerTemplate = '<div style="font-size:8px;width:100%;text-align:center"><span class="pageNumber"></span> / <span class="totalPages"></span></div>';
  const pdf = await canvas.pdf({ format: 'A4', landscape: true, printBackground: true, margin: { top: '10mm', bottom: '14mm', left: '10mm', right: '10mm' }, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate });
  writeFileSync('e2e/artifacts/allergens.pdf', pdf);
  console.log('The allergen sheet is in e2e/artifacts/allergens.pdf');
}

try {
  await page.goto('/api/v1/menu');
  await ask(call, 'GET', '/staff/auth/csrf');
  await ask(call, 'POST', '/staff/auth/login', {
    email: process.env.STAFF_EMAIL ?? 'encargado@example.com',
    password: process.env.STAFF_PASSWORD ?? 'Str0ng!Pass#1',
    remember_device: false,
  });
  if (task === 'real') await load(REAL_MENU, true);
  else if (task === 'demo') await seedDemo();
  else await printSheet();
} finally {
  await browser.close();
}
