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
