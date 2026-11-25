import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startReceiver, startSim } from './helpers.ts';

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

const paid = async () => {
  const session = await sim.create();
  await sim.post(`/s/${session.id}/pay`);
  receiver.hooks.length = 0;
  return session;
};

describe('POST /v1/refunds', () => {
  it('refunds the full amount and sends refund.succeeded', async () => {
    const session = await paid();
    const response = await sim.post('/v1/refunds', { session_id: session.id });
    const refund = await response.json();
    expect(response.status).toBe(201);
    expect(refund).toMatchObject({ session_id: session.id, amount_cents: 1250, status: 'succeeded' });
    expect(JSON.parse(receiver.hooks[0]?.body ?? '')).toMatchObject({
      type: 'refund.succeeded',
      data: { refund_id: refund.id, session_id: session.id, amount_cents: 1250, currency: 'EUR' },
    });
  });

  it('refunds a partial amount, then only what is left', async () => {
    const session = await paid();
    expect((await sim.post('/v1/refunds', { session_id: session.id, amount_cents: 250 })).status).toBe(201);
    const rest = await (await sim.post('/v1/refunds', { session_id: session.id })).json();
    expect(rest.amount_cents).toBe(1000);
    expect((await sim.post('/v1/refunds', { session_id: session.id, amount_cents: 1 })).status).toBe(400);
  });

  it.each([0, 1.5, 5000])('rejects the amount %s', async (amount) => {
    const session = await paid();
    expect((await sim.post('/v1/refunds', { session_id: session.id, amount_cents: amount })).status).toBe(400);
  });

  it('returns the first result for a repeated idempotency key', async () => {
    const session = await paid();
    const headers = { 'idempotency-key': 'k1' };
    const first = await (await sim.post('/v1/refunds', { session_id: session.id, amount_cents: 100 }, headers)).json();
    const second = await (await sim.post('/v1/refunds', { session_id: session.id, amount_cents: 100 }, headers)).json();
    expect(second).toEqual(first);
    expect(receiver.hooks).toHaveLength(1);
  });

  it('treats different idempotency keys as different refunds', async () => {
    const session = await paid();
    const first = await (await sim.post('/v1/refunds', { session_id: session.id, amount_cents: 100 }, { 'idempotency-key': 'a' })).json();
    const second = await (await sim.post('/v1/refunds', { session_id: session.id, amount_cents: 100 }, { 'idempotency-key': 'b' })).json();
    expect(second.id).not.toBe(first.id);
  });

  it('rejects an unknown session, an open session and a missing body', async () => {
    const open = await sim.create();
    expect((await sim.post('/v1/refunds', { session_id: 'cs_missing' })).status).toBe(404);
    expect((await sim.post('/v1/refunds', { session_id: open.id })).status).toBe(400);
    expect((await sim.post('/v1/refunds')).status).toBe(400);
  });
});
