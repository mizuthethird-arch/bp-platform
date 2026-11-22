import { createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto';

export type TestSubscription = { privateKey: Buffer; publicKey: string; auth: string };

const SALT_LENGTH = 16;
const TAG_LENGTH = 16;
const HEADER_LENGTH = SALT_LENGTH + 4 + 1;
const POINT_LENGTH = 65;

/** Creates the key pair and auth secret a browser would hand to the app when it subscribes. */
export function createSubscription(): TestSubscription {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return {
    privateKey: ecdh.getPrivateKey(),
    publicKey: ecdh.getPublicKey().toString('base64url'),
    auth: randomBytes(16).toString('base64url'),
  };
}

const derive = (key: Buffer, salt: Buffer, info: Buffer | string, length: number) =>
  Buffer.from(hkdfSync('sha256', key, salt, info, length));

/** Removes the padding of one record: the last non-zero byte is the delimiter. */
const unpad = (record: Buffer) => record.subarray(0, Math.max(record.findLastIndex((byte) => byte !== 0), 0));

/**
 * Decrypts an aes128gcm Web Push body (RFC 8188 and RFC 8291) with the key pair of the subscription.
 * Throws when the header is wrong or a record does not authenticate.
 */
export function decrypt(body: Buffer, subscription: TestSubscription): string {
  const recordSize = body.length < HEADER_LENGTH ? 0 : body.readUInt32BE(SALT_LENGTH);
  if (body.length < HEADER_LENGTH + POINT_LENGTH || body[HEADER_LENGTH - 1] !== POINT_LENGTH || recordSize <= TAG_LENGTH + 1) {
    throw new Error('Invalid header');
  }
  const salt = body.subarray(0, SALT_LENGTH);
  const senderPublic = body.subarray(HEADER_LENGTH, HEADER_LENGTH + POINT_LENGTH);
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(subscription.privateKey);
  const receiverPublic = ecdh.getPublicKey();
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), receiverPublic, senderPublic]);
  const ikm = derive(ecdh.computeSecret(senderPublic), Buffer.from(subscription.auth, 'base64url'), keyInfo, 32);
  const key = derive(ikm, salt, 'Content-Encoding: aes128gcm\0', 16);
  const nonce = derive(ikm, salt, 'Content-Encoding: nonce\0', 12);

  const records: Buffer[] = [];
  const encrypted = body.subarray(HEADER_LENGTH + POINT_LENGTH);
  for (let offset = 0, index = 0; offset < encrypted.length; offset += recordSize, index += 1) {
    const record = encrypted.subarray(offset, offset + recordSize);
    const iv = Buffer.from(nonce);
    iv.writeUInt32BE((iv.readUInt32BE(8) ^ index) >>> 0, 8);
    const decipher = createDecipheriv('aes-128-gcm', key, iv);
    decipher.setAuthTag(record.subarray(-TAG_LENGTH));
    records.push(unpad(Buffer.concat([decipher.update(record.subarray(0, -TAG_LENGTH)), decipher.final()])));
  }
  return Buffer.concat(records).toString('utf8');
}
