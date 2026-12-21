import { sign, type WebhookEvent } from '../../domain/signing.js';

/** Posts the event to the url, signed in the X-Sim-Signature header. Returns false when the receiver is unreachable or does not answer 2xx. */
export async function deliver(url: string, secret: string, event: WebhookEvent): Promise<boolean> {
  const body = JSON.stringify(event);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-sim-signature': sign(secret, body) },
      body,
    });
    return response.ok;
  } catch {
    return false;
  }
}
