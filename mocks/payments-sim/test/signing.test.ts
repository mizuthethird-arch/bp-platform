import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sign } from '../src/domain/signing.ts';
import { isSignedBy, parts, startSim } from './helpers.ts';

let sim: Awaited<ReturnType<typeof startSim>>;

beforeEach(async () => {
  sim = await startSim();
});

afterEach(() => sim.close());

describe('sign', () => {
  it('signs "<t>.<body>" with HMAC-SHA-256', () => {
    const digest = createHmac('sha256', 's').update('1700000000.body').digest('hex');
    expect(sign('s', 'body', 1700000000)).toBe(`t=1700000000,v1=${digest}`);
  });

  it('uses the current time by default', () => {
    expect(Math.abs(Number(parts(sign('s', 'body')).t) - Date.now() / 1000)).toBeLessThan(5);
  });
});

describe('GET /v1/webhook-samples', () => {
  it('has a valid, a replayed and a tampered sample', async () => {
    const samples = await (await sim.get('/v1/webhook-samples')).json();
    const age = (sample: { signature: string }) => Date.now() / 1000 - Number(parts(sample.signature).t);
    expect(isSignedBy(samples.valid)).toBe(true);
    expect(age(samples.valid)).toBeLessThan(5);
    expect(isSignedBy(samples.replayed)).toBe(true);
    expect(age(samples.replayed)).toBeGreaterThan(3000);
    expect(isSignedBy(samples.tampered)).toBe(false);
    expect(JSON.parse(samples.tampered.body).data.amount_cents).toBe(1);
  });
});
