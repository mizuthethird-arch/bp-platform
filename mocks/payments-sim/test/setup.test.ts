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

const openSetup = async (body: Record<string, unknown> = {}) => {
  const response = await sim.post('/v1/setup-sessions', body);
  return { status: response.status, setup: (await response.json()) as { id: string; url: string; status: string } };
};

describe('setup sessions', () => {
  it('opens a setup session with a hosted page', async () => {
    const { status, setup } = await openSetup({ return_url: 'https://bp.test/cuenta' });
    expect(status).toBe(201);
    expect(setup.status).toBe('open');
    expect(setup.url).toBe(`https://pay.test/setup/${setup.id}`);
  });

  it('opens a setup session without a body', async () => {
    const response = await sim.post('/v1/setup-sessions');
    expect(response.status).toBe(201);
    expect((await response.json()).return_url).toBeUndefined();
  });

  it('rejects a return url that is not http', async () => {
    const response = await sim.post('/v1/setup-sessions', { return_url: 'javascript:alert(1)' });
    expect(response.status).toBe(400);
  });

  it('shows the card choice on the hosted page', async () => {
    const { setup } = await openSetup();
    const html = await (await sim.get(`/setup/${setup.id}`)).text();
    expect(html).toContain('Guardar tarjeta');
    expect(html).toContain('4242');
  });

  it('answers 404 for an unknown setup page', async () => {
    expect((await sim.get('/setup/nope')).status).toBe(404);
  });

  it('saves the chosen card and sends a signed setup.succeeded with brand and last 4 only', async () => {
    const { setup } = await openSetup({ return_url: 'https://bp.test/cuenta' });
    const page = await sim.form(`/setup/${setup.id}/save`, { card: 'mastercard' });
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('https://bp.test/cuenta');
    expect(receiver.hooks).toHaveLength(1);
    const hook = receiver.hooks[0]!;
    expect(isSignedBy(hook)).toBe(true);
    const event = JSON.parse(hook.body);
    expect(event.type).toBe('setup.succeeded');
    expect(event.data.setup_id).toBe(setup.id);
    expect(event.data.payment_method).toEqual({ id: expect.stringMatching(/^pm_/), brand: 'mastercard', last4: '4444' });
  });

  it('saves a Visa card when no card is chosen', async () => {
    const { setup } = await openSetup();
    await sim.form(`/setup/${setup.id}/save`, {});
    expect(JSON.parse(receiver.hooks[0]!.body).data.payment_method).toMatchObject({ brand: 'visa', last4: '4242' });
  });

  it('saves a Visa card when the form has no body', async () => {
    const { setup } = await openSetup();
    expect((await fetch(`${sim.base}/setup/${setup.id}/save`, { method: 'POST' })).status).toBe(200);
    expect(JSON.parse(receiver.hooks[0]!.body).data.payment_method.brand).toBe('visa');
  });

  it('takes one result only', async () => {
    const { setup } = await openSetup();
    await sim.form(`/setup/${setup.id}/fail`, {});
    expect((await sim.form(`/setup/${setup.id}/save`, {})).status).toBe(400);
    expect(receiver.hooks).toHaveLength(0);
  });

  it('shows the result page once a setup is done', async () => {
    const { setup } = await openSetup();
    await sim.form(`/setup/${setup.id}/fail`, {});
    expect(await (await sim.get(`/setup/${setup.id}`)).text()).toContain('Estado: failed');
  });
});

describe('payment methods', () => {
  it('detaches a saved card once', async () => {
    const { setup } = await openSetup();
    await sim.form(`/setup/${setup.id}/save`, {});
    const id = JSON.parse(receiver.hooks[0]!.body).data.payment_method.id as string;
    const first = await fetch(`${sim.base}/v1/payment-methods/${id}`, { method: 'DELETE' });
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ id, detached: true });
    expect((await fetch(`${sim.base}/v1/payment-methods/${id}`, { method: 'DELETE' })).status).toBe(404);
  });

  it('answers 404 for a card it never saved', async () => {
    expect((await fetch(`${sim.base}/v1/payment-methods/pm_nope`, { method: 'DELETE' })).status).toBe(404);
  });
});
