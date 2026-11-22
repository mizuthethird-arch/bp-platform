import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import webpush from 'web-push';
import { otherVapid, startSink, vapid } from './helpers.ts';

let sink: Awaited<ReturnType<typeof startSink>>;

beforeEach(async () => {
  sink = await startSink();
});

afterEach(() => {
  sink.close();
});

const captured = async (query = '') => (await (await sink.get(`/captured${query}`)).json()) as Array<Record<string, any>>;
const SUBJECT = 'mailto:dev@barpraza.test';

describe('POST /subscriptions', () => {
  it('creates a test subscription with an endpoint on the sink and a key pair', async () => {
    const subscription = await sink.subscribe();
    expect(subscription.endpoint).toBe(`https://push.test/push/${subscription.id}`);
    expect(Buffer.from(subscription.keys.p256dh, 'base64url')).toHaveLength(65);
    expect(Buffer.from(subscription.keys.auth, 'base64url')).toHaveLength(16);
  });
});

describe('POST /push/:id', () => {
  it('captures a web-push send signed with the local VAPID keys, with its decrypted payload', async () => {
    const subscription = await sink.subscribe();
    const payload = JSON.stringify({ title: 'Pedido listo', body: 'Tu pedido #12 está listo' });
    const response = await sink.push(subscription, payload);
    expect(response.status).toBe(201);
    const [entry] = await captured();
    expect(entry).toMatchObject({ subscription_id: subscription.id, payload, ttl: 60, vapid_subject: SUBJECT });
    expect(typeof entry?.id).toBe('string');
    expect(typeof entry?.received_at).toBe('string');
  });

  it('keeps payloads with characters that need several bytes', async () => {
    const subscription = await sink.subscribe();
    await sink.push(subscription, 'Ñoño ☕ pulpo á feira');
    expect((await captured())[0]?.payload).toBe('Ñoño ☕ pulpo á feira');
  });

  it('answers 404 for an unknown subscription', async () => {
    const subscription = await sink.subscribe();
    const response = await sink.push({ ...subscription, endpoint: 'https://push.test/push/unknown' }, 'x');
    expect(response.status).toBe(404);
  });

  it('rejects a request without a VAPID header', async () => {
    const subscription = await sink.subscribe();
    const response = await sink.push(subscription, 'x', { headers: { authorization: '' } });
    expect(response.status).toBe(401);
    expect(await captured()).toEqual([]);
  });

  it('rejects a request signed with a VAPID key that is not the local one', async () => {
    const subscription = await sink.subscribe();
    const response = await sink.push(subscription, 'x', { keys: otherVapid });
    expect(response.status).toBe(401);
    expect(await captured()).toEqual([]);
  });

  it('rejects a token signed by another key even when it names the local public key', async () => {
    const subscription = await sink.subscribe();
    const forged = webpush.getVapidHeaders('https://push.test', SUBJECT, otherVapid.publicKey, otherVapid.privateKey, 'aes128gcm');
    const authorization = forged.Authorization.replace(/k=[^,\s]+/, `k=${vapid.publicKey}`);
    const response = await sink.push(subscription, 'x', { headers: { authorization } });
    expect(response.status).toBe(401);
  });

  it('rejects an expired VAPID token', async () => {
    const subscription = await sink.subscribe();
    const expired = webpush.getVapidHeaders('https://push.test', SUBJECT, vapid.publicKey, vapid.privateKey, 'aes128gcm', 1000);
    const response = await sink.push(subscription, 'x', { headers: { authorization: expired.Authorization } });
    expect(response.status).toBe(401);
  });

  it.each([
    ['a scheme that is not vapid', 'Bearer abc'],
    ['a header without a token', 'vapid k=abc'],
    ['a token that is not a JWT', 'vapid t=abc,k=abc'],
    ['a token with a payload that is not JSON', `vapid t=e30.${Buffer.from('nope').toString('base64url')}.c2ln,k=abc`],
  ])('rejects %s', async (_name, authorization) => {
    const subscription = await sink.subscribe();
    expect((await sink.push(subscription, 'x', { headers: { authorization } })).status).toBe(401);
  });

  it('rejects a payload that was changed after encryption', async () => {
    const subscription = await sink.subscribe();
    const response = await sink.push(subscription, 'x', { tamper: true });
    expect(response.status).toBe(400);
    expect(await captured()).toEqual([]);
  });

  it('rejects a body that is not aes128gcm', async () => {
    const subscription = await sink.subscribe();
    const response = await sink.push(subscription, 'x', { headers: { 'content-encoding': 'aesgcm' } });
    expect(response.status).toBe(400);
  });

  it('rejects an empty body and a body shorter than the aes128gcm header', async () => {
    const subscription = await sink.subscribe();
    const vapidHeader = webpush.getVapidHeaders('https://push.test', SUBJECT, vapid.publicKey, vapid.privateKey, 'aes128gcm');
    const path = new URL(subscription.endpoint).pathname;
    for (const body of [undefined, Buffer.from('short')]) {
      const response = await fetch(`${sink.base}${path}`, {
        method: 'POST',
        headers: { authorization: vapidHeader.Authorization, 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream' },
        body,
      });
      expect(response.status).toBe(400);
    }
  });
});

describe('push headers', () => {
  it('stores the topic and urgency and rejects an urgency that does not exist', async () => {
    const subscription = await sink.subscribe();
    await sink.push(subscription, 'x', { headers: { topic: 'order-12', urgency: 'high' } });
    expect((await captured())[0]).toMatchObject({ topic: 'order-12', urgency: 'high' });
    const response = await sink.push(subscription, 'x', { headers: { urgency: 'whenever' } });
    expect(response.status).toBe(400);
  });
});

describe('GET /readyz', () => {
  it('is ready', async () => {
    expect((await sink.get('/readyz')).status).toBe(200);
  });
});

describe('GET /captured', () => {
  it('lists every request in order and filters by subscription', async () => {
    const first = await sink.subscribe();
    const second = await sink.subscribe();
    await sink.push(first, 'one');
    await sink.push(second, 'two');
    await sink.push(first, 'three');
    expect((await captured()).map((entry) => entry.payload)).toEqual(['one', 'two', 'three']);
    expect((await captured(`?subscription_id=${first.id}`)).map((entry) => entry.payload)).toEqual(['one', 'three']);
  });

  it('is emptied by DELETE /captured', async () => {
    const subscription = await sink.subscribe();
    await sink.push(subscription, 'one');
    const response = await fetch(`${sink.base}/captured`, { method: 'DELETE' });
    expect(response.status).toBe(204);
    expect(await captured()).toEqual([]);
  });
});

describe('GET /vapid-public-key', () => {
  it('returns the public key a browser needs to subscribe', async () => {
    expect(await (await sink.get('/vapid-public-key')).json()).toEqual({ public_key: vapid.publicKey });
  });
});
