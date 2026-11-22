import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { sign } from '../src/signing.ts';

const SECRET = 'test-secret';
type Hook = { signature: string; body: string };

let sim: Server;
let receiver: Server;
let hooks: Hook[];
let receiverStatus: number;
let base: string;

const listen = (server: Server) =>
  new Promise<string>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`));
  });

beforeEach(async () => {
  hooks = [];
  receiverStatus = 200;
  receiver = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      hooks.push({ signature: String(req.headers.signature), body });
      res.statusCode = receiverStatus;
      res.end();
    });
  });
  const hookUrl = await listen(receiver);
  sim = buildApp({ publicUrl: 'https://pay.test', webhookSecret: SECRET, webhookUrl: hookUrl }).listen(0, '127.0.0.1');
  base = await new Promise((resolve) =>
    sim.on('listening', () => resolve(`http://127.0.0.1:${(sim.address() as AddressInfo).port}`)),
  );
});

afterEach(() => {
  sim.close();
  receiver.close();
});

const post = (path: string, body?: unknown, headers: Record<string, string> = {}) =>
  fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const create = async (extra: Record<string, unknown> = {}) => {
  const response = await post('/v1/checkout-sessions', { amount_cents: 1250, currency: 'EUR', method: 'card', ...extra });
  return (await response.json()) as { id: string; url: string; status: string };
};

const parts = (signature: string) => {
  const [t, v1] = signature.split(',').map((part) => part.split('=')[1]);
  return { t: String(t), v1 };
};

const isSignedBy = (sample: Hook) => {
  const { t, v1 } = parts(sample.signature);
  return createHmac('sha256', SECRET).update(`${t}.${sample.body}`).digest('hex') === v1;
};

describe('checkout sessions', () => {
  it('creates a session with a hosted url', async () => {
    const response = await post('/v1/checkout-sessions', { amount_cents: 1250, currency: 'EUR', method: 'bizum' });
    const session = await response.json();
    expect(response.status).toBe(201);
    expect(session).toMatchObject({ status: 'open', amount_cents: 1250, currency: 'EUR', method: 'bizum' });
    expect(session.url).toBe(`https://pay.test/s/${session.id}`);
  });

  it.each([
    [{ amount_cents: 0, currency: 'EUR', method: 'card' }],
    [{ amount_cents: 12.5, currency: 'EUR', method: 'card' }],
    [{ amount_cents: 10_000_001, currency: 'EUR', method: 'card' }],
    [{ amount_cents: 100, currency: 'USD', method: 'card' }],
    [{ amount_cents: 100, currency: 'EUR', method: 'cash' }],
    [{ amount_cents: 100, currency: 'EUR', method: 'card', return_url: 'javascript:alert(1)' }],
    [{ amount_cents: 100, currency: 'EUR', method: 'card', return_url: 'not a url' }],
    [undefined],
  ])('rejects the invalid body %j', async (body) => {
    const response = await post('/v1/checkout-sessions', body);
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe('validation_error');
  });

  it('reads a session and answers 404 for an unknown one', async () => {
    const session = await create();
    expect(await (await fetch(`${base}/v1/checkout-sessions/${session.id}`)).json()).toMatchObject({ id: session.id });
    expect((await fetch(`${base}/v1/checkout-sessions/cs_missing`)).status).toBe(404);
  });
});

describe('hosted page', () => {
  it('shows Pagar, Fallar and 3DS buttons', async () => {
    const session = await create();
    const html = await (await fetch(`${base}/s/${session.id}`)).text();
    expect(html).toContain('Pagar');
    expect(html).toContain('Fallar');
    expect(html).toContain('Pagar con 3DS');
    expect(html).toContain('12.50 EUR');
  });

  it('answers 404 for an unknown session', async () => {
    expect((await fetch(`${base}/s/cs_missing`)).status).toBe(404);
  });

  it('pressing Pagar posts a signed payment.succeeded', async () => {
    const session = await create();
    const response = await post(`/s/${session.id}/pay`);
    expect(await response.text()).toContain('paid');
    expect(hooks).toHaveLength(1);
    expect(isSignedBy(hooks[0]!)).toBe(true);
    expect(JSON.parse(hooks[0]!.body)).toMatchObject({
      type: 'payment.succeeded',
      data: { session_id: session.id, amount_cents: 1250, currency: 'EUR', method: 'card' },
    });
  });

  it('pressing Fallar posts payment.failed', async () => {
    const session = await create();
    await post(`/s/${session.id}/fail`);
    expect(JSON.parse(hooks[0]!.body).type).toBe('payment.failed');
    expect((await (await fetch(`${base}/v1/checkout-sessions/${session.id}`)).json()).status).toBe('failed');
  });

  it('3DS shows a challenge first and sends no webhook until it is answered', async () => {
    const session = await create();
    const html = await (await post(`/s/${session.id}/3ds`)).text();
    expect(html).toContain('3D Secure');
    expect(html).toContain('Autenticar');
    expect(hooks).toHaveLength(0);
    await post(`/s/${session.id}/pay`);
    expect(hooks).toHaveLength(1);
  });

  it('refuses a second result and shows the result page afterwards', async () => {
    const session = await create({ return_url: 'https://app.test/back' });
    await post(`/s/${session.id}/pay`);
    const again = await post(`/s/${session.id}/fail`);
    expect(again.status).toBe(400);
    expect(hooks).toHaveLength(1);
    const html = await (await fetch(`${base}/s/${session.id}`)).text();
    expect(html).toContain('Estado: paid');
    expect(html).toContain('https://app.test/back');
  });

  it('still answers when the webhook receiver fails or is unreachable', async () => {
    receiverStatus = 500;
    const failing = await create();
    expect((await post(`/s/${failing.id}/pay`)).status).toBe(200);
    receiver.close();
    const unreachable = await create();
    expect((await post(`/s/${unreachable.id}/pay`)).status).toBe(200);
  });
});

describe('refunds', () => {
  const paid = async () => {
    const session = await create();
    await post(`/s/${session.id}/pay`);
    hooks.length = 0;
    return session;
  };

  it('refunds the full amount and sends refund.succeeded', async () => {
    const session = await paid();
    const response = await post('/v1/refunds', { session_id: session.id });
    const refund = await response.json();
    expect(response.status).toBe(201);
    expect(refund).toMatchObject({ session_id: session.id, amount_cents: 1250, status: 'succeeded' });
    expect(JSON.parse(hooks[0]!.body)).toMatchObject({ type: 'refund.succeeded', data: { refund_id: refund.id } });
  });

  it('refunds a partial amount, then only what is left', async () => {
    const session = await paid();
    expect((await post('/v1/refunds', { session_id: session.id, amount_cents: 250 })).status).toBe(201);
    const rest = await (await post('/v1/refunds', { session_id: session.id })).json();
    expect(rest.amount_cents).toBe(1000);
    const over = await post('/v1/refunds', { session_id: session.id, amount_cents: 1 });
    expect(over.status).toBe(400);
  });

  it.each([0, 1.5, 5000])('rejects the amount %s', async (amount) => {
    const session = await paid();
    expect((await post('/v1/refunds', { session_id: session.id, amount_cents: amount })).status).toBe(400);
  });

  it('returns the first result for a repeated idempotency key', async () => {
    const session = await paid();
    const headers = { 'idempotency-key': 'k1' };
    const first = await (await post('/v1/refunds', { session_id: session.id, amount_cents: 100 }, headers)).json();
    const second = await (await post('/v1/refunds', { session_id: session.id, amount_cents: 100 }, headers)).json();
    expect(second).toEqual(first);
    expect(hooks).toHaveLength(1);
  });

  it('rejects an unknown, open or missing session', async () => {
    const open = await create();
    expect((await post('/v1/refunds', { session_id: 'cs_missing' })).status).toBe(404);
    expect((await post('/v1/refunds', { session_id: open.id })).status).toBe(400);
    expect((await post('/v1/refunds')).status).toBe(404);
  });
});

describe('webhook samples', () => {
  it('has a valid, a replayed and a tampered sample', async () => {
    const samples = await (await fetch(`${base}/v1/webhook-samples`)).json();
    const age = (sample: Hook) => Date.now() / 1000 - Number(parts(sample.signature).t);
    expect(isSignedBy(samples.valid)).toBe(true);
    expect(age(samples.valid)).toBeLessThan(5);
    expect(isSignedBy(samples.replayed)).toBe(true);
    expect(age(samples.replayed)).toBeGreaterThan(3000);
    expect(isSignedBy(samples.tampered)).toBe(false);
    expect(JSON.parse(samples.tampered.body).data.amount_cents).toBe(1);
  });
});

describe('without a webhook url', () => {
  it('settles without sending anything', async () => {
    const quiet = buildApp({ publicUrl: 'https://pay.test', webhookSecret: SECRET }).listen(0, '127.0.0.1');
    await new Promise((resolve) => quiet.on('listening', resolve));
    const url = `http://127.0.0.1:${(quiet.address() as AddressInfo).port}`;
    const session = await (
      await fetch(`${url}/v1/checkout-sessions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ amount_cents: 100, currency: 'EUR', method: 'card' }),
      })
    ).json();
    expect((await fetch(`${url}/s/${session.id}/pay`, { method: 'POST' })).status).toBe(200);
    quiet.close();
  });
});

describe('health and signing', () => {
  it('answers /healthz and /readyz', async () => {
    expect((await fetch(`${base}/healthz`)).status).toBe(200);
    expect((await fetch(`${base}/readyz`)).status).toBe(200);
  });

  it('signs "<t>.<body>" with HMAC-SHA-256', () => {
    const digest = createHmac('sha256', 's').update('1700000000.body').digest('hex');
    expect(sign('s', 'body', 1700000000)).toBe(`t=1700000000,v1=${digest}`);
  });
});
