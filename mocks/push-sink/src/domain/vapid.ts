import { createPublicKey, verify } from 'node:crypto';
import { z } from 'zod';
import { DomainError } from './errors.js';

const claimsSchema = z.object({ exp: z.number(), sub: z.string() });

const fail = () => new DomainError('unauthorized', 'Invalid VAPID authorization');

/**
 * Checks the `Authorization: vapid t=<jwt>,k=<public key>` header of a push request: the key must be the local
 * VAPID public key, the ES256 signature must verify with it and the token must not be expired.
 * Returns the `sub` claim.
 */
export function verifyVapid(header: string | undefined, publicKey: string, nowSeconds: number): { subject: string } {
  const token = header?.match(/^vapid\s.*\bt=([^,\s]+)/i)?.[1];
  const key = header?.match(/\bk=([^,\s]+)/)?.[1];
  if (!token || key !== publicKey) throw fail();
  try {
    const [head, body, signature] = token.split('.');
    const point = Buffer.from(publicKey, 'base64url');
    const verifier = createPublicKey({
      key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') },
      format: 'jwk',
    });
    const signed = Buffer.from(`${head}.${body}`);
    const valid = verify('sha256', signed, { key: verifier, dsaEncoding: 'ieee-p1363' }, Buffer.from(String(signature), 'base64url'));
    const claims = claimsSchema.parse(JSON.parse(Buffer.from(String(body), 'base64url').toString('utf8')));
    if (!valid || claims.exp <= nowSeconds) throw fail();
    return { subject: claims.sub };
  } catch {
    throw fail();
  }
}
