import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createConnection, type RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { callJson } from '../e2e/helpers/http.ts';
import { availableVariant, freePlaces, placeOrder } from './orders.ts';

const RABBIT = 'http://127.0.0.1:15672/api';
const headers = { Authorization: `Basic ${Buffer.from('guest:guest').toString('base64')}` };
const ORDER_EVERY_MS = 2_000;
/** Longer than the last retry of a consumer, which waits 5 minutes. */
const SETTLE_MS = 420_000;
const CONSUMERS = { 'order.created': ['reports', 'notify', 'customers', 'growth', 'channels'], 'inventory.reserve_stock': ['inventory'] };

const name = `Caos ${randomUUID().slice(0, 8)}`;
const placed: string[] = [];
const report: string[] = [];
let failedCalls = 0;
let isDriving = true;
let driver: Promise<void>;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const compose = (...args: string[]) => execFileSync('docker', ['compose', '--profile', 'core', '--profile', 'full', ...args], { stdio: 'ignore' });

async function rows<T>(sql: string, values: unknown[] = []): Promise<T[]> {
  const db = await createConnection({ host: '127.0.0.1', user: 'root', password: readFileSync('secrets/mysql_root_password.txt', 'utf8').trim() });
  const [found] = await db.query<RowDataPacket[]>(sql, values);
  await db.end();
  return found as T[];
}

/** Waits until the check is true and returns the seconds it took. An error counts as "not yet". */
async function secondsUntil(what: string, check: () => Promise<boolean>, limitMs: number): Promise<number> {
  const start = Date.now();
  while (!(await check().catch(() => false))) {
    if (Date.now() - start > limitMs) throw new Error(`${what}: not within ${limitMs / 1000} s`);
    await pause(1_000);
  }
  return Math.round((Date.now() - start) / 1000);
}

/** Places an order every 2 seconds. Like a phone, it repeats a failed order with the same Idempotency-Key until it is taken. */
async function drive(variant: string, places: string[]): Promise<void> {
  while (isDriving) {
    const order = { variant, pickup: places.pop() ?? '', name };
    const key = randomUUID();
    let id = '';
    while (id === '') {
      id = await placeOrder(order, { 'Idempotency-Key': key }).catch(() => '');
      if (id === '') failedCalls += 1;
      await pause(ORDER_EVERY_MS);
    }
    placed.push(id);
  }
}

const nextOrder = async (limitMs: number) => {
  const before = placed.length;
  return secondsUntil('the next order', () => Promise.resolve(placed.length > before), limitMs);
};
const waiting = async () => (await rows<{ total: number }>('SELECT COUNT(*) AS total FROM ordering.outbox WHERE published_at IS NULL'))[0]?.total ?? 0;
const dlqs = async () =>
  (await callJson<{ name: string; messages: number }[]>(`${RABBIT}/queues/bp`, { headers })).filter((queue) => queue.name.endsWith('.dlq') && queue.messages > 0).map((queue) => queue.name);

/** The orders of this run whose event is not in the inbox of a service that needs it. */
async function lostEvents(): Promise<string[]> {
  const lost: string[] = [];
  for (const [type, services] of Object.entries(CONSUMERS)) {
    for (const service of services) {
      const missing = await rows<{ id: string }>(
        `SELECT o.id FROM ordering.orders o
          LEFT JOIN ordering.outbox e ON e.type = ? AND e.payload LIKE CONCAT('%', o.id, '%')
          LEFT JOIN ${service}.inbox i ON i.message_id = e.id
         WHERE o.customer_name = ? AND i.message_id IS NULL`,
        [type, name],
      );
      lost.push(...missing.map(({ id }) => `${type} of ${id} in ${service}`));
    }
  }
  return lost;
}

/** The orders of this run whose status in reports is not the one in ordering. */
const staleStates = () =>
  rows<{ id: string; status: string; reported: string | null }>(
    `SELECT o.id, o.status, s.status AS reported FROM ordering.orders o
      LEFT JOIN reports.order_states s ON s.order_id = o.id COLLATE utf8mb4_0900_ai_ci
     WHERE o.customer_name = ? AND NOT (s.status <=> o.status COLLATE utf8mb4_0900_ai_ci)`,
    [name],
  );

beforeAll(async () => {
  expect(await dlqs()).toEqual([]);
  driver = drive(await availableVariant(), await freePlaces());
  await nextOrder(60_000);
}, 120_000);

afterAll(async () => {
  isDriving = false;
  await driver;
  mkdirSync('e2e/artifacts', { recursive: true });
  writeFileSync('e2e/artifacts/chaos.md', ['| Drill | Result |', '| --- | --- |', ...report, ''].join('\n'));
}, 60_000);

describe('with an order every 2 seconds', () => {
  it('ordering is killed and starts again', async () => {
    compose('kill', 'ordering');
    await pause(10_000);
    compose('start', 'ordering');
    report.push(`| Ordering killed for 10 s | Next order ${await nextOrder(120_000)} s after it started |`);
  }, 200_000);

  it('RabbitMQ stops for 2 minutes: orders are still taken, their events wait and then leave', async () => {
    compose('stop', 'rabbitmq');
    const before = placed.length;
    await pause(120_000);
    const held = await waiting();
    expect(placed.length).toBeGreaterThan(before);
    expect(held).toBeGreaterThan(0);
    compose('start', 'rabbitmq');
    const drained = await secondsUntil('the outbox of ordering', async () => (await waiting()) === 0, 180_000);
    report.push(`| RabbitMQ stopped for 120 s | ${placed.length - before} orders taken, ${held} events waited, all left ${drained} s after it started |`);
  }, 400_000);

  it('MySQL stops for a minute, longer than the 20 deliveries that RabbitMQ gives a message by itself', async () => {
    compose('stop', 'mysql');
    await pause(60_000);
    compose('start', 'mysql');
    report.push(`| MySQL stopped for 60 s | Next order ${await nextOrder(180_000)} s after it started |`);
  }, 300_000);

  it('loses no event, repeats no order and leaves the DLQs empty', async () => {
    isDriving = false;
    await driver;
    const settled = await secondsUntil('every event in its services', async () => (await waiting()) === 0 && (await lostEvents()).length === 0 && (await staleStates()).length === 0, SETTLE_MS).catch(async (error: unknown) => {
      throw new Error(`${String(error)}: ${(await lostEvents()).slice(0, 10).join(', ')} ${JSON.stringify((await staleStates()).slice(0, 10))}`);
    });

    const orders = await rows<{ id: string; status: string }>('SELECT id, status FROM ordering.orders WHERE customer_name = ?', [name]);
    expect(orders.map(({ id }) => id).sort()).toEqual([...placed].sort());
    const created = await rows<{ id: string }>("SELECT o.id FROM ordering.orders o JOIN ordering.outbox e ON e.type = 'order.created' AND e.payload LIKE CONCAT('%', o.id, '%') WHERE o.customer_name = ?", [name]);
    expect(created).toHaveLength(placed.length);
    expect(await dlqs()).toEqual([]);

    const cancelled = orders.filter(({ status }) => status === 'cancelled').length;
    report.push(`| Whole run | ${placed.length} orders, ${failedCalls} calls repeated, 0 events lost, 0 orders twice, DLQs empty. Settled in ${settled} s. ${cancelled} orders cancelled because the stock did not answer in 10 s |`);
    console.log(report.join('\n'));
  }, SETTLE_MS + 60_000);
});
