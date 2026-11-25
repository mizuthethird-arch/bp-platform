import { createHmac, randomUUID } from 'node:crypto';

export type WebhookEvent = { id: string; type: string; created: number; data: Record<string, unknown> };

const now = () => Math.floor(Date.now() / 1000);

/** Builds the event body a webhook carries. */
export function buildEvent(type: string, data: Record<string, unknown>): WebhookEvent {
  return { id: `evt_${randomUUID()}`, type, created: now(), data };
}

/** Returns the Signature header value `t=<unix seconds>,v1=<HMAC-SHA-256 hex of "<t>.<body>">`. */
export function sign(secret: string, body: string, timestamp = now()): string {
  const digest = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  return `t=${timestamp},v1=${digest}`;
}

export type SignedSample = { signature: string; body: string };

const REPLAY_AGE_SECONDS = 3600;

/**
 * Returns three samples for a receiver to test with: a valid one, a replayed one (correct signature, timestamp
 * one hour old) and a tampered one (the amount changed after signing).
 */
export function buildSamples(secret: string): Record<'valid' | 'replayed' | 'tampered', SignedSample> {
  const event = buildEvent('payment.succeeded', { session_id: 'cs_sample', amount_cents: 1250, currency: 'EUR', method: 'card' });
  const body = JSON.stringify(event);
  const tamperedBody = JSON.stringify({ ...event, data: { ...event.data, amount_cents: 1 } });
  return {
    valid: { signature: sign(secret, body), body },
    replayed: { signature: sign(secret, body, now() - REPLAY_AGE_SECONDS), body },
    tampered: { signature: sign(secret, body), body: tamperedBody },
  };
}
