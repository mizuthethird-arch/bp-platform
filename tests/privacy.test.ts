import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createConnection, type Connection, type RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { availableVariant, freePlaces } from './orders.ts';

const PASSWORD = 'Str0ng!Pass#1';
const OWNER = 'encargado@example.com';
const EXPORT_FILES = ['avisos', 'consentimientos', 'fidelidad', 'habituales', 'lista-de-espera', 'pagos', 'pedidos', 'perfil', 'preferencias', 'whatsapp'].map((name) => `${name}.json`);
const REPLIERS = ['booking', 'channels', 'growth', 'notify', 'ordering', 'payments'];

const mark = randomUUID().slice(0, 8);
const name = `Ana ${mark}`;
const email = `privacidad-${mark}@example.com`;
const folder = mkdtempSync(join(tmpdir(), 'bp-privacy-'));
const report: string[] = [];

let db: Connection;
let orderId = '';

/** Calls the API with the cookies of one person, kept in a curl cookie jar. Throws on 4xx and 5xx. */
function api<T>(person: string, method: string, path: string, body?: object, extra: string[] = []): T {
  const jar = join(folder, `${person}.txt`);
  const csrf = () => /__Host-bp_csrf\s+(\S+)/.exec(readFileSync(jar, { encoding: 'utf8', flag: 'a+' }))?.[1] ?? '';
  const call = (args: string[]) => execFileSync('curl', ['-sSkf', '-m', '20', '-b', jar, '-c', jar, '-H', 'Origin: https://bp.localhost', ...args], { encoding: 'utf8' });
  if (csrf() === '') call(['https://bp.localhost/api/v1/staff/auth/csrf']);
  const send = body ? ['-H', 'Content-Type: application/json', '-d', JSON.stringify(body)] : [];
  const answer = call(['-X', method, '-H', `X-CSRF-Token: ${csrf()}`, ...send, ...extra, `https://bp.localhost/api/v1${path}`]);
  return (answer === '' ? undefined : JSON.parse(answer)) as T;
}

async function rows<T>(sql: string, values: unknown[] = []): Promise<T[]> {
  return (await db.query<RowDataPacket[]>(sql, values))[0] as T[];
}

/** Every table of every database with the text in any column. The outbox is left out: published events are deleted after 7 days. */
async function tablesWith(text: string): Promise<string[]> {
  const columns = await rows<{ place: string; names: string }>(
    `SELECT CONCAT('\`', table_schema, '\`.\`', table_name, '\`') AS place, GROUP_CONCAT('\`', column_name, '\`') AS names
       FROM information_schema.columns
      WHERE table_schema NOT IN ('mysql', 'sys', 'information_schema', 'performance_schema')
        AND data_type IN ('char', 'varchar', 'text', 'mediumtext', 'longtext', 'json') AND table_name <> 'outbox'
      GROUP BY table_schema, table_name`,
  );
  const found: string[] = [];
  for (const { place, names } of columns) {
    const [match] = await rows<{ total: number }>(`SELECT COUNT(*) AS total FROM ${place} WHERE CONCAT_WS('|', ${names}) LIKE ?`, [`%${text}%`]);
    if (match && match.total > 0) found.push(place.replaceAll('`', ''));
  }
  return found.sort();
}

beforeAll(async () => {
  db = await createConnection({ host: '127.0.0.1', user: 'root', password: readFileSync('secrets/mysql_root_password.txt', 'utf8').trim() });
  await db.query('SET SESSION group_concat_max_len = 100000');
  api('ana', 'POST', '/auth/register', { email, password: PASSWORD, display_name: name, consents: { terms: true } });
  const order = { items: [{ variant_id: await availableVariant(), qty: 1 }], pickup: (await freePlaces()).pop(), customer_name: name, customer_email: email };
  orderId = api<{ id: string }>('ana', 'POST', '/orders', order, ['-H', `Idempotency-Key: ${randomUUID()}`]).id;
  api('owner', 'POST', '/staff/auth/login', { email: OWNER, password: PASSWORD, remember_device: false });
  for (const to of ['preparing', 'ready', 'collected']) api('owner', 'POST', `/orders/${orderId}/status`, { to });
  await vi.waitFor(async () => expect(await rows('SELECT 1 FROM growth.loyalty_ledger WHERE order_id = ?', [orderId])).toHaveLength(1), { timeout: 30_000, interval: 500 });
}, 90_000);

afterAll(async () => {
  await db.end();
  mkdirSync('e2e/artifacts', { recursive: true });
  writeFileSync('e2e/artifacts/privacy.md', ['| Request | Result |', '| --- | --- |', ...report, ''].join('\n'));
});

describe('the requests of a customer', () => {
  it('exports what every service keeps, behind a link that works once', async () => {
    const start = Date.now();
    api('ana', 'POST', '/me/data-export');
    const [ready] = await vi.waitFor(async () => {
      const found = await rows<{ url: string }>("SELECT payload->>'$.data.export_url' AS url FROM customers.outbox WHERE type = 'customer.export_ready' AND payload->>'$.data.email' = ?", [email]);
      expect(found).toHaveLength(1);
      return found;
    }, { timeout: 30_000, interval: 500 });
    const zip = join(folder, 'export.zip');
    const link = `https://bp.localhost${new URL(ready?.url ?? '').pathname}`;
    execFileSync('curl', ['-sSkf', '-o', zip, link]);
    const read = (file: string) => execFileSync('unzip', ['-p', zip, file], { encoding: 'utf8' });
    expect(execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8' }).trim().split('\n').sort()).toEqual(EXPORT_FILES);
    expect(read('perfil.json')).toContain(email);
    expect(read('pedidos.json')).toContain(orderId);
    expect(read('fidelidad.json')).toContain(orderId);
    expect(read('avisos.json')).toContain(email);
    expect(() => execFileSync('curl', ['-sSkf', '-o', zip, link], { stdio: 'ignore' })).toThrow();
    report.push(`| Export | ${EXPORT_FILES.length} files, downloaded ${Math.round((Date.now() - start) / 1000)} s after the request |`);
  }, 60_000);

  it('erases the name and the email from every database, and keeps the amount of the order', async () => {
    const [kept] = await rows<{ user_id: string }>('SELECT user_id FROM customers.customers WHERE email = ?', [email]);
    expect(await tablesWith(email)).not.toEqual([]);
    const start = Date.now();
    const { request_id } = api<{ request_id: string }>('ana', 'DELETE', '/me');
    await vi.waitFor(async () => expect(await rows('SELECT status FROM customers.data_requests WHERE id = ?', [request_id])).toEqual([{ status: 'done' }]), { timeout: 60_000, interval: 500 });
    const seconds = Math.round((Date.now() - start) / 1000);
    expect((await rows<{ service: string }>('SELECT service FROM customers.erasure_replies WHERE request_id = ? ORDER BY service', [request_id])).map(({ service }) => service)).toEqual(REPLIERS);
    expect(await tablesWith(email)).toEqual([]);
    expect(await tablesWith(name)).toEqual([]);
    expect(await rows('SELECT total_cents > 0 AS kept FROM ordering.orders WHERE id = ?', [orderId])).toEqual([{ kept: 1 }]);
    report.push(`| Erasure | Closed in ${seconds} s by ${REPLIERS.length} services. The id without a name stays in ${(await tablesWith(kept?.user_id ?? '')).join(', ')} |`);
    console.log(report.join('\n'));
  }, 120_000);
});
