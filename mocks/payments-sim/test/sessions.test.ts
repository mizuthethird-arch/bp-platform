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

  it.each(['card', 'bizum', 'wallet'])('accepts the method %s', async (method) => {
    expect((await sim.post('/v1/checkout-sessions', { amount_cents: 100, currency: 'EUR', method })).status).toBe(201);
  });

  it('opens a session without a method, chosen later on the page', async () => {
    const response = await sim.post('/v1/checkout-sessions', { amount_cents: 900, currency: 'EUR' });
    expect(response.status).toBe(201);
    expect((await response.json()).method).toBeNull();
  });

  it.each([
    [{ amount_cents: 100, currency: 'EUR', method: 'apple_pay' }],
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
  it('shows the card, Bizum and wallet choice and the Pagar, Rechazar and 3-D Secure buttons', async () => {
    const session = await sim.create();
    const html = await (await sim.get(`/s/${session.id}`)).text();
    for (const text of ['Tarjeta', 'Bizum', 'Wallet', '>Pagar<', '>Rechazar<', '>3-D Secure<', '12.50 EUR']) {
      expect(html).toContain(text);
    }
  });

  it('sends the method chosen on the page, and the one of the session when none is chosen', async () => {
    const chosen = await sim.create();
    await sim.form(`/s/${chosen.id}/pay`, { method: 'bizum' });
    const preset = await sim.create({ method: 'wallet' });
    await sim.post(`/s/${preset.id}/pay`);
    expect(receiver.hooks.map((hook) => JSON.parse(hook.body).data.method)).toEqual(['bizum', 'wallet']);
  });

  it('pays by card when the request has no body at all', async () => {
    const session = await sim.create();
    expect((await fetch(`${sim.base}/s/${session.id}/pay`, { method: 'POST' })).status).toBe(200);
    expect(JSON.parse(receiver.hooks[0]?.body ?? '').data.method).toBe('card');
  });

  it('refuses a method the page does not offer', async () => {
    const session = await sim.create();
    expect((await sim.form(`/s/${session.id}/pay`, { method: 'cash' })).status).toBe(400);
    expect(receiver.hooks).toHaveLength(0);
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

  it('pressing Rechazar posts payment.failed with card_declined', async () => {
    const session = await sim.create();
    await sim.post(`/s/${session.id}/fail`);
    expect(JSON.parse(receiver.hooks[0]?.body ?? '')).toMatchObject({
      type: 'payment.failed',
      data: { session_id: session.id, reason: 'card_declined' },
    });
    expect((await (await sim.get(`/v1/checkout-sessions/${session.id}`)).json()).status).toBe('failed');
  });

  it('3DS shows a challenge first and sends no webhook until it is answered', async () => {
    const session = await sim.create();
    const html = await (await sim.form(`/s/${session.id}/3ds`, { method: 'card' })).text();
    expect(html).toContain('3-D Secure');
    expect(html).toContain('Autenticar');
    expect(html).toContain('Rechazar');
    expect(html).toContain('name="method" value="card"');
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
