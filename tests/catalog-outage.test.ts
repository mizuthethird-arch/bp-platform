import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { callJson } from '../e2e/helpers/http.ts';

const QUEUE = 'test.catalog-outage';
const RABBIT = 'http://127.0.0.1:15672/api';
const OUTAGE_MS = 30_000;
const headers = { 'Content-Type': 'application/json', Authorization: `Basic ${Buffer.from('guest:guest').toString('base64')}` };

const compose = (...args: string[]) => execFileSync('docker', ['compose', ...args], { encoding: 'utf8' });
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface Delivery {
  payload: string;
}

const take = () =>
  callJson<Delivery[]>(`${RABBIT}/queues/bp/${QUEUE}/get`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ count: 50, ackmode: 'ack_requeue_false', encoding: 'auto' }),
  });

const jar = join(mkdtempSync(join(tmpdir(), 'outage-')), 'cookies');
let dish = '';

const csrf = () => /__Host-bp_csrf\s+(\S+)/.exec(readFileSync(jar, 'utf8'))?.[1] ?? '';

/** Calls the platform with curl, which resolves bp.localhost on every system, and keeps the session cookies. */
function call(method: string, path: string, body?: object): { status: number; body: string } {
  const send = body ? ['-H', 'Content-Type: application/json', '--data-binary', '@-'] : [];
  const token = method === 'GET' ? [] : ['-H', `X-CSRF-Token: ${csrf()}`, '-H', 'Origin: https://bp.localhost'];
  const out = execFileSync(
    'curl',
    ['-sk', '-X', method, '-b', jar, '-c', jar, '-w', '\n%{http_code}', ...token, ...send, `https://bp.localhost${path}`],
    { encoding: 'utf8', input: body ? JSON.stringify(body) : '' },
  );
  const end = out.lastIndexOf('\n');
  return { status: Number(out.slice(end + 1)), body: out.slice(0, end) };
}

const setAvailable = (isAvailable: boolean) =>
  call('PATCH', `/api/v1/products/${dish}/availability`, { is_available: isAvailable }).status;

beforeAll(async () => {
  await callJson(`${RABBIT}/queues/bp/${QUEUE}`, { method: 'PUT', headers, body: JSON.stringify({ durable: true }) });
  await callJson(`${RABBIT}/bindings/bp/e/bp.events/q/${QUEUE}`, { method: 'POST', headers, body: JSON.stringify({ routing_key: 'menu.availability' }) });

  call('GET', '/api/v1/staff/auth/csrf');
  expect(call('POST', '/api/v1/staff/auth/login', { email: 'encargado@example.com', password: 'Str0ng!Pass#1' }).status).toBe(200);
  const menu = JSON.parse(call('GET', '/api/v1/admin/products').body) as { items: { id: string; name: string }[] };
  dish = menu.items.find((item) => item.name === 'Pulpo á feira')?.id ?? '';
  expect(dish).not.toBe('');
  expect(setAvailable(true)).toBe(200);
  await pause(2000);
  await take();
});

afterAll(async () => {
  compose('start', 'rabbitmq');
  setAvailable(true);
  await callJson(`${RABBIT}/queues/bp/${QUEUE}`, { method: 'DELETE', headers });
  rmSync(jar, { force: true });
});

describe('a RabbitMQ outage', () => {
  it('keeps availability changes in the outbox and delivers each once when the broker is back', async () => {
    compose('stop', 'rabbitmq');
    expect(setAvailable(false)).toBe(200);
    expect(setAvailable(true)).toBe(200);
    await pause(OUTAGE_MS);
    compose('up', '-d', '--no-deps', '--wait', 'rabbitmq');

    const received: Delivery[] = [];
    const deadline = Date.now() + 60_000;
    while (received.length < 2 && Date.now() < deadline) {
      await pause(1000);
      received.push(...(await take()));
    }
    await pause(5000);
    received.push(...(await take()));

    const events = received.map((delivery) => JSON.parse(delivery.payload) as { data: { product_id: string; is_available: boolean } });
    expect(events.map((event) => [event.data.product_id, event.data.is_available])).toEqual([
      [dish, false],
      [dish, true],
    ]);
  }, 180_000);
});
