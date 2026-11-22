import type { AddressInfo } from 'node:net';
import webpush from 'web-push';
import { buildApp } from '../src/adapters/http/app.ts';

export const vapid = webpush.generateVAPIDKeys();
export const otherVapid = webpush.generateVAPIDKeys();

export type Subscription = { id: string; endpoint: string; keys: { p256dh: string; auth: string } };

/** Starts push-sink on a free port with the test VAPID public key. */
export async function startSink() {
  const server = buildApp({ vapidPublicKey: vapid.publicKey, publicUrl: 'https://push.test' }).listen(0, '127.0.0.1');
  const base = await new Promise<string>((resolve) =>
    server.on('listening', () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)),
  );
  const subscribe = async () => {
    const response = await fetch(`${base}/subscriptions`, { method: 'POST' });
    return (await response.json()) as Subscription;
  };

  /** Sends a real Web Push request (built by the web-push library) to the sink, like a service would. */
  const push = async (
    subscription: Subscription,
    payload: string,
    options: { keys?: webpush.VapidKeys; headers?: Record<string, string>; tamper?: boolean } = {},
  ) => {
    const keys = options.keys ?? vapid;
    const details = webpush.generateRequestDetails(subscription, payload, {
      vapidDetails: { subject: 'mailto:dev@barpraza.test', publicKey: keys.publicKey, privateKey: keys.privateKey },
      contentEncoding: 'aes128gcm',
      TTL: 60,
    });
    const body = Buffer.from(details.body as Buffer);
    if (options.tamper) body[body.length - 1] = (body[body.length - 1] ?? 0) ^ 1;
    const headers = new Headers(details.headers as Record<string, string>);
    Object.entries(options.headers ?? {}).forEach(([name, value]) => headers.set(name, value));
    return fetch(`${base}${new URL(subscription.endpoint).pathname}`, {
      method: 'POST',
      headers,
      body,
    });
  };
  return { base, subscribe, push, get: (path: string) => fetch(`${base}${path}`), close: () => server.close() };
}
