import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createConnection, type Connection, type RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { callJson } from '../e2e/helpers/http.ts';

const RABBIT = 'http://127.0.0.1:15672/api';
const VENUE_ID = '11111111-1111-1111-1111-111111111111';
const STEP_TIMEOUT_MS = 10_000;
const headers = { 'Content-Type': 'application/json', Authorization: `Basic ${Buffer.from('guest:guest').toString('base64')}` };

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Recreates the ordering container with INVENTORY_RESERVE set, so the stock step waits for bp-inventory. */
function runOrdering(inventoryReserve: 'on' | 'off'): void {
  execFileSync('docker', ['compose', 'up', '-d', '--no-deps', '--wait', 'ordering'], {
    encoding: 'utf8',
    env: { ...process.env, INVENTORY_RESERVE: inventoryReserve },
  });
}

/** Calls the platform with curl, which resolves bp.localhost on every system. */
function call(method: string, path: string, body?: object, extra: string[] = []): { status: number; body: string } {
  const send = body ? ['-H', 'Content-Type: application/json', '--data-binary', '@-'] : [];
  const out = execFileSync('curl', ['-sk', '-X', method, '-w', '\n%{http_code}', ...extra, ...send, `https://bp.localhost${path}`], {
    encoding: 'utf8',
    input: body ? JSON.stringify(body) : '',
  });
  const end = out.lastIndexOf('\n');
  return { status: Number(out.slice(end + 1)), body: out.slice(0, end) };
}

interface Slot {
  starts_at: string;
  remaining: number;
}

/** A business date a week ahead, so the slots do not depend on the time of the run. */
const slotDate = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);

const freeSlots = (): Slot[] =>
  (JSON.parse(call('GET', `/api/v1/pickup-slots?date=${slotDate}`).body) as { slots: Slot[] }).slots;
const remainingAt = (startsAt: string): number => freeSlots().find((slot) => slot.starts_at === startsAt)?.remaining ?? 0;

let variantId = '';
let db: Connection;

/** Places one order for the last free slot of a day a week ahead and returns its id and slot. */
function placeOrder(): { id: string; slot: string } {
  const slot = freeSlots().at(-1)?.starts_at ?? '';
  expect(slot).not.toBe('');
  const placed = call(
    'POST',
    '/api/v1/orders',
    { items: [{ variant_id: variantId, qty: 1 }], pickup: slot, customer_name: 'Saga' },
    ['-H', `Idempotency-Key: ${randomUUID()}`],
  );
  expect(placed.status).toBe(201);
  return { id: (JSON.parse(placed.body) as { id: string }).id, slot };
}

async function orderRow(id: string): Promise<RowDataPacket> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT o.status, o.cancel_reason, s.status AS saga_status,
            (SELECT COUNT(*) FROM order_events e WHERE e.order_id = o.id AND e.to_status = 'cancelled') AS cancellations
       FROM orders o JOIN order_sagas s ON s.order_id = o.id WHERE o.id = ?`,
    [id],
  );
  return rows[0] as RowDataPacket;
}

async function waitForSaga(id: string, status: string): Promise<RowDataPacket> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const row = await orderRow(id);
    if (row['saga_status'] === status) return row;
    await pause(500);
  }
  throw new Error(`saga of ${id} did not reach ${status}`);
}

/** Publishes a stock.reserved reply as bp-inventory would. The real service is stopped while this suite runs, so only these replies answer. */
async function replyStock(orderId: string, ok: boolean): Promise<void> {
  const envelope = {
    id: randomUUID(),
    type: 'stock.reserved',
    occurred_at: new Date().toISOString(),
    producer: 'inventory',
    venue_id: VENUE_ID,
    data: { order_id: orderId, ok, missing: ok ? [] : [variantId] },
  };
  const published = await callJson<{ routed: boolean }>(`${RABBIT}/exchanges/bp/bp.events/publish`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      properties: { message_id: envelope.id, content_type: 'application/json', delivery_mode: 2 },
      routing_key: 'stock.reserved',
      payload: JSON.stringify(envelope),
      payload_encoding: 'string',
    }),
  });
  expect(published.routed).toBe(true);
}

beforeAll(async () => {
  execFileSync('docker', ['compose', 'stop', 'inventory']);
  runOrdering('on');
  const menu = JSON.parse(call('GET', '/api/v1/menu').body) as {
    categories: { items: { is_available: boolean; variants: { id: string }[] }[] }[];
  };
  variantId = menu.categories.flatMap((category) => category.items).find((item) => item.is_available)?.variants[0]?.id ?? '';
  expect(variantId).not.toBe('');
  db = await createConnection({
    host: '127.0.0.1',
    user: 'ordering',
    password: readFileSync('secrets/db_password_ordering.txt', 'utf8').trim(),
    database: 'ordering',
  });
}, 180_000);

afterAll(async () => {
  await db.end();
  runOrdering('on');
  execFileSync('docker', ['compose', 'up', '-d', '--no-deps', '--wait', 'inventory']);
}, 180_000);

describe('the order saga in the running platform', () => {
  it('finishes when bp-inventory reserves the stock and keeps the slot place', async () => {
    const { id, slot } = placeOrder();
    const before = remainingAt(slot);
    await replyStock(id, true);
    expect(await waitForSaga(id, 'done')).toMatchObject({ status: 'new', cancel_reason: null });
    expect(remainingAt(slot)).toBe(before);
  }, 120_000);

  it('cancels with stock_refused and frees the slot when bp-inventory refuses', async () => {
    const { id, slot } = placeOrder();
    const held = remainingAt(slot);
    await replyStock(id, false);
    expect(await waitForSaga(id, 'failed')).toMatchObject({ status: 'cancelled', cancel_reason: 'stock_refused' });
    expect(remainingAt(slot)).toBe(held + 1);
  }, 120_000);

  it('cancels with saga_failed and frees the slot when no reply comes within the step timeout', async () => {
    const { id, slot } = placeOrder();
    const held = remainingAt(slot);
    await pause(STEP_TIMEOUT_MS);
    expect(await waitForSaga(id, 'failed')).toMatchObject({ status: 'cancelled', cancel_reason: 'saga_failed' });
    expect(remainingAt(slot)).toBe(held + 1);
  }, 120_000);

  it('resumes an open saga after the ordering container crashed and cancels the order exactly once', async () => {
    const { id, slot } = placeOrder();
    const held = remainingAt(slot);
    execFileSync('docker', ['compose', 'kill', 'ordering']);
    await pause(STEP_TIMEOUT_MS);
    runOrdering('on');
    expect(await waitForSaga(id, 'failed')).toMatchObject({
      status: 'cancelled',
      cancel_reason: 'saga_failed',
      cancellations: 1,
    });
    expect(remainingAt(slot)).toBe(held + 1);
  }, 180_000);
});
