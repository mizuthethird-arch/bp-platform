import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPublicKey, createPrivateKey, sign, verify } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SERVICES, SERVICES_WITH_DB, generateSecrets } from '../scripts/gen-secrets.ts';

let root = '';

const read = (path: string) => readFileSync(join(root, path), 'utf8');

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'bp-secrets-'));
  mkdirSync(join(root, 'env'));
  for (const service of SERVICES) {
    writeFileSync(join(root, 'env', `${service}.env.example`), `SERVICE_NAME=bp-${service}\n`);
  }
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('generateSecrets', () => {
  it('lists the 21 services', () => {
    expect(SERVICES).toHaveLength(21);
    expect(SERVICES_WITH_DB).toHaveLength(19);
    expect(SERVICES_WITH_DB).not.toContain('gateway');
    expect(SERVICES_WITH_DB).not.toContain('realtime');
  });

  it('writes an EC P-256 JWK set for JWT_SIGNING_KEYS and the active kid', () => {
    generateSecrets(root);
    const kid = read('secrets/jwt_active_kid.txt');
    const set = JSON.parse(read('secrets/jwt_signing_keys.txt'));
    expect(kid.length).toBeGreaterThan(8);
    expect(set.keys).toHaveLength(1);
    const [jwk] = set.keys;
    expect(jwk).toMatchObject({ kty: 'EC', crv: 'P-256', kid, use: 'sig', alg: 'ES256' });
    const message = Buffer.from('hello');
    const signature = sign('sha256', message, createPrivateKey({ key: jwk, format: 'jwk' }));
    const publicKey = createPublicKey({ key: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y }, format: 'jwk' });
    expect(verify('sha256', message, publicKey, signature)).toBe(true);
  });

  it('writes the public half of the signing keys for the gateway', () => {
    generateSecrets(root);
    const [privateJwk] = JSON.parse(read('secrets/jwt_signing_keys.txt')).keys;
    const [publicJwk] = JSON.parse(read('secrets/jwt_public_keys.txt')).keys;
    expect(publicJwk).toEqual({ kty: 'EC', crv: 'P-256', x: privateJwk.x, y: privateJwk.y, kid: privateJwk.kid, use: 'sig', alg: 'ES256' });
  });

  it('writes 32-byte MAGIC_LINK_CODE_PEPPER, GATEWAY_INTERNAL_KEY, the client secrets and the kitchen print token', () => {
    generateSecrets(root);
    for (const name of ['magic_link_code_pepper', 'gateway_internal_key', 'service_client_secret_scheduler', 'service_client_secret_ordering', 'service_client_secret_reports', 'service_client_secret_payments', 'service_client_secret_customers', 'service_client_secret_identity', 'service_client_secret_booking', 'service_client_secret_staffing', 'service_client_secret_intel', 'service_client_secret_procurement', 'service_client_secret_ops', 'service_client_secret_channels', 'service_client_secret_notify', 'service_client_secret_venue', 'service_client_secret_growth', 'service_client_secret_content', 'gift_card_code_secret', 'whatsapp_app_secret', 'whatsapp_verify_token', 'sms_auth_token', 'channels_encryption_key', 'mfa_secret_key', 'print_token_kitchen']) {
      expect(Buffer.from(read(`secrets/${name}.txt`), 'base64url')).toHaveLength(32);
    }
  });

  it('writes VAPID keys: 65-byte public point and 32-byte private scalar', () => {
    generateSecrets(root);
    const publicKey = Buffer.from(read('secrets/vapid_public_key.txt'), 'base64url');
    expect(publicKey).toHaveLength(65);
    expect(publicKey[0]).toBe(4);
    expect(Buffer.from(read('secrets/vapid_private_key.txt'), 'base64url')).toHaveLength(32);
  });

  it('writes one different DB password per service that has a database', () => {
    generateSecrets(root);
    const passwords = SERVICES_WITH_DB.map((service) => read(`secrets/db_password_${service}.txt`));
    expect(new Set(passwords).size).toBe(SERVICES_WITH_DB.length);
    for (const password of passwords) expect(password.length).toBeGreaterThanOrEqual(24);
    expect(existsSync(join(root, 'secrets/db_password_gateway.txt'))).toBe(false);
  });

  it('writes secret files without a trailing newline', () => {
    generateSecrets(root);
    expect(read('secrets/gateway_internal_key.txt')).not.toMatch(/\s$/);
  });

  it('creates env/<service>.env from each example', () => {
    generateSecrets(root);
    for (const service of SERVICES) {
      expect(read(`env/${service}.env`)).toBe(`SERVICE_NAME=bp-${service}\n`);
    }
  });

  it('never overwrites an existing secret or env file', () => {
    mkdirSync(join(root, 'secrets'));
    writeFileSync(join(root, 'secrets/db_password_catalog.txt'), 'mine');
    writeFileSync(join(root, 'secrets/jwt_active_kid.txt'), 'kid-mine');
    writeFileSync(join(root, 'env/catalog.env'), 'SERVICE_NAME=edited\n');
    generateSecrets(root);
    const before = read('secrets/gateway_internal_key.txt');
    generateSecrets(root);
    expect(read('secrets/db_password_catalog.txt')).toBe('mine');
    expect(read('secrets/jwt_active_kid.txt')).toBe('kid-mine');
    expect(read('env/catalog.env')).toBe('SERVICE_NAME=edited\n');
    expect(read('secrets/gateway_internal_key.txt')).toBe(before);
  });

  it('adds the keys an existing env file lacks and keeps its own values', () => {
    writeFileSync(join(root, 'env/catalog.env.example'), 'SERVICE_NAME=bp-catalog\n# Bucket\nS3_BUCKET=bp-media\n');
    writeFileSync(join(root, 'env/catalog.env'), 'SERVICE_NAME=mine');
    generateSecrets(root);
    generateSecrets(root);
    expect(read('env/catalog.env')).toBe('SERVICE_NAME=mine\nS3_BUCKET=bp-media\n');
  });

  it('fails when an env example is missing', () => {
    rmSync(join(root, 'env/venue.env.example'));
    expect(() => generateSecrets(root)).toThrow('env/venue.env.example');
  });
});
