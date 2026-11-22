import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { join } from 'node:path';

export const SERVICES = [
  'gateway', 'identity', 'venue', 'realtime', 'catalog', 'ordering', 'reports',
  'payments', 'inventory', 'customers', 'content', 'notify', 'ops', 'fiscal',
  'growth', 'booking', 'staffing', 'hardware', 'channels', 'intel', 'procurement',
];

export const SERVICES_WITH_DB = SERVICES.filter((s) => s !== 'gateway' && s !== 'realtime');

const randomBase64Url = (bytes: number) => randomBytes(bytes).toString('base64url');

/** Writes the file only when it does not exist yet. Returns the file content. */
function writeOnce(path: string, make: () => string): string {
  if (existsSync(path)) return readFileSync(path, 'utf8');
  const value = make();
  writeFileSync(path, value, { mode: 0o600 });
  return value;
}

function signingKeySet(kid: string): string {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = { ...privateKey.export({ format: 'jwk' }), kid, use: 'sig', alg: 'ES256' };
  return JSON.stringify({ keys: [jwk] });
}

function vapidKeys(): { publicKey: string; privateKey: string } {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const { x, y, d } = privateKey.export({ format: 'jwk' });
  const point = Buffer.concat([Buffer.from([4]), Buffer.from(x ?? '', 'base64url'), Buffer.from(y ?? '', 'base64url')]);
  return { publicKey: point.toString('base64url'), privateKey: d ?? '' };
}

/**
 * Creates secrets/*.txt (Docker secrets) and env/<service>.env from env/<service>.env.example under `root`.
 * Existing files are never touched, so running it again keeps every value.
 */
export function generateSecrets(root: string): void {
  const secrets = join(root, 'secrets');
  mkdirSync(secrets, { recursive: true });
  const secret = (name: string, make: () => string) => writeOnce(join(secrets, `${name}.txt`), make);

  const kid = secret('jwt_active_kid', () => randomBase64Url(12));
  secret('jwt_signing_keys', () => signingKeySet(kid));
  secret('magic_link_code_pepper', () => randomBase64Url(32));
  secret('gateway_internal_key', () => randomBase64Url(32));

  const vapid = vapidKeys();
  secret('vapid_public_key', () => vapid.publicKey);
  secret('vapid_private_key', () => vapid.privateKey);

  for (const service of SERVICES_WITH_DB) {
    secret(`db_password_${service}`, () => randomBase64Url(24));
  }

  for (const service of SERVICES) {
    const example = join(root, 'env', `${service}.env.example`);
    if (!existsSync(example)) throw new Error(`Missing env/${service}.env.example`);
    const target = join(root, 'env', `${service}.env`);
    if (!existsSync(target)) copyFileSync(example, target);
  }
}
