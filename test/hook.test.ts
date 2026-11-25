import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { sendHook } from '../scripts/hook.ts';

type Received = { body: string; headers: Record<string, string | string[] | undefined>; method?: string };
let server: Server | undefined;

function receiver(status = 200): Promise<{ url: string; received: Received[] }> {
  const received: Received[] = [];
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      received.push({ body, headers: req.headers, method: req.method });
      res.statusCode = status;
      res.end('ok');
    });
  });
  return new Promise((resolve) =>
    server?.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${(server?.address() as { port: number }).port}/hook`, received })),
  );
}

afterEach(() => new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined))));

describe('sendHook', () => {
  it('posts the sample payload with an HMAC-SHA256 signature', async () => {
    const { url, received } = await receiver();
    const result = await sendHook({ provider: 'aggregators', event: 'uber-eats-order', url, secret: 's3cret' });
    expect(result.status).toBe(200);
    expect(received).toHaveLength(1);
    expect(received[0]?.method).toBe('POST');
    expect(received[0]?.headers['content-type']).toBe('application/json');
    const expected = createHmac('sha256', 's3cret').update(received[0]?.body ?? '').digest('hex');
    expect(received[0]?.headers['x-bp-signature']).toBe(`sha256=${expected}`);
    expect(JSON.parse(received[0]?.body ?? '')).toHaveProperty('event_type');
  });

  it('returns the status the receiver answered', async () => {
    const { url } = await receiver(401);
    expect((await sendHook({ provider: 'sms-whatsapp', event: 'sms-status', url, secret: 'x' })).status).toBe(401);
  });

  it('fails when the url is missing', async () => {
    await expect(sendHook({ provider: 'aggregators', event: 'uber-eats-order', url: '', secret: 'x' })).rejects.toThrow(/HOOK_URL/);
  });

  it('fails with the available events when the sample does not exist', async () => {
    await expect(sendHook({ provider: 'aggregators', event: 'nope', url: 'http://127.0.0.1:1/', secret: 'x' })).rejects.toThrow(/uber-eats-order/);
    await expect(sendHook({ provider: 'nope', event: 'x', url: 'http://127.0.0.1:1/', secret: 'x' })).rejects.toThrow(/no webhooks/);
  });

  it('rejects names that try to leave the webhooks folder', async () => {
    await expect(sendHook({ provider: '..', event: 'x', url: 'http://127.0.0.1:1/', secret: 'x' })).rejects.toThrow(/invalid/);
    await expect(sendHook({ provider: 'aggregators', event: '../x', url: 'http://127.0.0.1:1/', secret: 'x' })).rejects.toThrow(/invalid/);
  });
});
