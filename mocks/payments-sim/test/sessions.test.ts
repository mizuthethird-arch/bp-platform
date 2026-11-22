import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isSignedBy, startReceiver, startSim } from './helpers.ts';

let receiver: Awaited<ReturnType<typeof startReceiver>>;
let sim: Awaited<ReturnType<typeof startSim>>;

beforeEach(async () => {
  receiver = await startReceiver();
  sim = await startSim(receiver.url);
});

afterEach(() => {
  sim.close();
  receiver.close();
});

describe('checkout sessions', () => {
  it('creates a session with a hosted url', async () => {
    const response = await sim.post('/v1/checkout-sessions', { amount_cents: 1250, currency: 'EUR', method: 'bizum' });
    const session = await response.json();
    expect(response.status).toBe(201);
    expect(session).toMatchObject({ status: 'open', amount_cents: 1250, currency: 'EUR', method: 'bizum' });
    expect(session.url).toBe(`https://pay.test/s/${session.id}`);
  });

  it.each(['card', 'bizum', 'apple_pay', 'google_pay'])('accepts the method %s', async (method) => {
    expect((await sim.post('/v1/checkout-sessions', { amount_cents: 100, currency: 'EUR', method })).status).toBe(201);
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
    const response = await sim.post('/v1/checkout-sessions', body);
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe('validation_error');
  });

  it('reads a session and answers 404 for an unknown one', async () => {
    const session = await sim.create();
    expect(await (await sim.get(`/v1/checkout-sessions/${session.id}`)).json()).toMatchObject({ id: session.id });
    expect((await sim.get('/v1/checkout-sessions/cs_missing')).status).toBe(404);
  });
});

describe('hosted page', () => {
  it('shows Pagar, Fallar and 3DS buttons', async () => {
    const session = await sim.create();
    const html = await (await sim.get(`/s/${session.id}`)).text();
    expect(html).toContain('Pagar');
    expect(html).toContain('Fallar');
    expect(html).toContain('Pagar con 3DS');
    expect(html).toContain('12.50 EUR');
  });

  it('answers 404 for an unknown session', async () => {
    expect((await sim.get('/s/cs_missing')).status).toBe(404);
  });

  it('pressing Pagar posts a signed payment.succeeded', async () => {
    const session = await sim.create();
    expect(await (await sim.post(`/s/${session.id}/pay`)).text()).toContain('paid');
    expect(receiver.hooks).toHaveLength(1);
    expect(isSignedBy(receiver.hooks[0] as never)).toBe(true);
    expect(JSON.parse(receiver.hooks[0]?.body ?? '')).toMatchObject({
      type: 'payment.succeeded',
      data: { session_id: session.id, amount_cents: 1250, currency: 'EUR', method: 'card' },
    });
  });

  it('pressing Fallar posts payment.failed', async () => {
    const session = await sim.create();
    await sim.post(`/s/${session.id}/fail`);
    expect(JSON.parse(receiver.hooks[0]?.body ?? '').type).toBe('payment.failed');
    expect((await (await sim.get(`/v1/checkout-sessions/${session.id}`)).json()).status).toBe('failed');
  });

  it('3DS shows a challenge first and sends no webhook until it is answered', async () => {
    const session = await sim.create();
    const html = await (await sim.post(`/s/${session.id}/3ds`)).text();
    expect(html).toContain('3D Secure');
    expect(html).toContain('Autenticar');
    expect(receiver.hooks).toHaveLength(0);
    await sim.post(`/s/${session.id}/pay`);
    expect(receiver.hooks).toHaveLength(1);
  });

  it('answers 404 for the 3DS challenge of an unknown session', async () => {
    expect((await sim.post('/s/cs_missing/3ds')).status).toBe(404);
  });

  it('refuses a second result and shows the result page afterwards', async () => {
    const session = await sim.create({ return_url: 'https://app.test/back' });
    await sim.post(`/s/${session.id}/pay`);
    expect((await sim.post(`/s/${session.id}/fail`)).status).toBe(400);
    expect(receiver.hooks).toHaveLength(1);
    const html = await (await sim.get(`/s/${session.id}`)).text();
    expect(html).toContain('Estado: paid');
    expect(html).toContain('https://app.test/back');
  });

  it('shows no back link when the session has no return_url', async () => {
    const session = await sim.create();
    await sim.post(`/s/${session.id}/pay`);
    expect(await (await sim.get(`/s/${session.id}`)).text()).not.toContain('Volver');
  });

  it('still answers when the webhook receiver fails or is unreachable', async () => {
    receiver.state.status = 500;
    const failing = await sim.create();
    expect((await sim.post(`/s/${failing.id}/pay`)).status).toBe(200);
    receiver.close();
    const unreachable = await sim.create();
    expect((await sim.post(`/s/${unreachable.id}/pay`)).status).toBe(200);
  });
});

describe('without a webhook url', () => {
  it('settles without sending anything', async () => {
    const quiet = await startSim();
    const session = await quiet.create();
    expect((await quiet.post(`/s/${session.id}/pay`)).status).toBe(200);
    quiet.close();
  });
});

describe('health', () => {
  it('answers /healthz and /readyz', async () => {
    expect((await sim.get('/healthz')).status).toBe(200);
    expect((await sim.get('/readyz')).status).toBe(200);
  });
});
