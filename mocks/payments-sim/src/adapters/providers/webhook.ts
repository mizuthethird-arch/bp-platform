import { sign, type WebhookEvent } from '../../domain/signing.js';

/** Posts the event signed to the url. Returns false when the receiver is unreachable or does not answer 2xx. */
export async function deliver(url: string, secret: string, event: WebhookEvent): Promise<boolean> {
  const body = JSON.stringify(event);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', signature: sign(secret, body) },
      body,
    });
    return response.ok;
  } catch {
    return false;
  }
}
