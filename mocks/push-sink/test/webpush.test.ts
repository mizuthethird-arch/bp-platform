import { describe, expect, it } from 'vitest';
import webpush from 'web-push';
import { createSubscription, decrypt } from '../src/domain/webpush.ts';

const encrypt = (subscription: ReturnType<typeof createSubscription>, text: string) =>
  Buffer.from(
    webpush.generateRequestDetails(
      { endpoint: 'https://push.test/x', keys: { p256dh: subscription.publicKey, auth: subscription.auth } },
      text,
      { contentEncoding: 'aes128gcm' },
    ).body as Buffer,
  );

describe('decrypt', () => {
  it('reads what the web-push library encrypts for the subscription', () => {
    const subscription = createSubscription();
    expect(decrypt(encrypt(subscription, 'hola'), subscription)).toBe('hola');
  });

  it('fails with another subscription', () => {
    expect(() => decrypt(encrypt(createSubscription(), 'hola'), createSubscription())).toThrow();
  });

  it('fails when the key id is not an uncompressed P-256 point', () => {
    const subscription = createSubscription();
    const body = encrypt(subscription, 'hola');
    body[20] = 1;
    expect(() => decrypt(body, subscription)).toThrow('Invalid header');
  });

  it('fails when the record size is too small to hold the tag', () => {
    const subscription = createSubscription();
    const body = encrypt(subscription, 'hola');
    body.writeUInt32BE(10, 16);
    expect(() => decrypt(body, subscription)).toThrow('Invalid header');
  });

  it('fails when the body is cut before the padding delimiter', () => {
    const subscription = createSubscription();
    const body = encrypt(subscription, 'hola');
    expect(() => decrypt(body.subarray(0, 86 + 16), subscription)).toThrow();
  });
});
