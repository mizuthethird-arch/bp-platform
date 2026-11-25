import { createHmac } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const NAME = /^[a-z0-9-]+$/;

type HookOptions = { provider: string; event: string; url: string; secret: string };

/**
 * Posts the sample payload mocks/wiremock/<provider>/webhooks/<event>.json to the url,
 * signed with HMAC-SHA256 in the X-Bp-Signature header, and returns the receiver's status.
 */
export async function sendHook({ provider, event, url, secret }: HookOptions): Promise<{ status: number }> {
  if (!url) throw new Error('HOOK_URL is not set: the gateway hook route does not exist yet, point it at your receiver');
  if (!NAME.test(provider) || !NAME.test(event)) throw new Error(`invalid provider or event name: ${provider} ${event}`);
  const dir = `mocks/wiremock/${provider}/webhooks`;
  if (!existsSync(dir)) throw new Error(`no webhooks for provider ${provider}`);
  const file = `${dir}/${event}.json`;
  if (!existsSync(file)) {
    const events = readdirSync(dir).map((name) => name.replace(/\.json$/, ''));
    throw new Error(`unknown event ${event} for ${provider}; available: ${events.join(', ')}`);
  }
  const body = readFileSync(file, 'utf8');
  const signature = createHmac('sha256', secret).update(body).digest('hex');
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-bp-signature': `sha256=${signature}` },
    body,
  });
  return { status: response.status };
}
