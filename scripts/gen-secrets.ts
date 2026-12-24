import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, appendFileSync } from 'node:fs';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { join } from 'node:path';

export const SERVICES = [
  'gateway', 'identity', 'venue', 'realtime', 'catalog', 'ordering', 'reports',
  'payments', 'inventory', 'customers', 'content', 'notify', 'ops', 'fiscal',
  'growth', 'booking', 'staffing', 'hardware', 'channels', 'intel', 'procurement',
];

export const SERVICES_WITH_DB = SERVICES.filter((s) => s !== 'gateway' && s !== 'realtime');

/** The monolith keeps its own database and env file until every path is extracted (T291). */
export const LEGACY = "legacy";

const DATABASES = [...SERVICES_WITH_DB, LEGACY];

const MONITOR_USER = 'otel_monitor';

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

/** The public members of a JWK set, so the gateway can verify tokens without the private keys. */
function publicKeySet(signingKeys: string): string {
  const keys = (JSON.parse(signingKeys) as { keys: Record<string, string>[] }).keys.map(({ kty, crv, x, y, kid, use, alg }) => ({ kty, crv, x, y, kid, use, alg }));
  return JSON.stringify({ keys });
}

function vapidKeys(): { publicKey: string; privateKey: string } {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const { x, y, d } = privateKey.export({ format: 'jwk' });
  const point = Buffer.concat([Buffer.from([4]), Buffer.from(String(x), 'base64url'), Buffer.from(String(y), 'base64url')]);
  return { publicKey: point.toString('base64url'), privateKey: String(d) };
}

function databasesSql(read: (name: string) => string): string {
  const statements = DATABASES.flatMap((service) => {
    const users = [
      { user: service, password: read(`db_password_${service}`), grants: 'SELECT, INSERT, UPDATE, DELETE, LOCK TABLES' },
      { user: `${service}_migrator`, password: read(`db_migrator_password_${service}`), grants: 'ALL' },
    ];
    return [
      `CREATE DATABASE IF NOT EXISTS \`${service}\`;`,
      ...users.flatMap(({ user, password, grants }) => [
        `CREATE USER IF NOT EXISTS '${user}'@'%' IDENTIFIED BY '${password}';`,
        `GRANT ${grants} ON \`${service}\`.* TO '${user}'@'%';`,
      ]),
    ];
  });
  const monitor = [
    `CREATE USER IF NOT EXISTS '${MONITOR_USER}'@'%' IDENTIFIED BY '${read('db_password_monitor')}';`,
    `GRANT PROCESS, REPLICATION CLIENT ON *.* TO '${MONITOR_USER}'@'%';`,
    `GRANT SELECT ON performance_schema.* TO '${MONITOR_USER}'@'%';`,
  ];
  return `${[...statements, ...monitor].join('\n')}\n`;
}

function writeDatabasesSql(root: string): void {
  const dir = join(root, 'mysql', 'init');
  mkdirSync(dir, { recursive: true });
  const read = (name: string) => readFileSync(join(root, 'secrets', `${name}.txt`), 'utf8');
  writeFileSync(join(dir, '01-databases.sql'), databasesSql(read), { mode: 0o600 });
}

/** Appends the settings the example has and the env file lacks, so a new one reaches a machine that already has the file. */
function addMissingSettings(example: string, target: string): void {
  const current = readFileSync(target, 'utf8');
  const keyOf = (line: string) => line.split('=')[0];
  const known = new Set(current.split(/\r?\n/).map(keyOf));
  const missing = readFileSync(example, 'utf8')
    .split(/\r?\n/)
    .filter((line) => /^[A-Z0-9_]+=/.test(line) && !known.has(keyOf(line)));
  if (missing.length === 0) return;
  const separator = current.endsWith('\n') ? '' : '\n';
  appendFileSync(target, `${separator}${missing.join('\n')}\n`);
}

/**
 * Creates secrets/*.txt (Docker secrets) and env/<service>.env from env/<service>.env.example under `root`.
 * Existing secrets and settings are never changed; an env file only gains the settings it lacks.
 * Also writes mysql/init/01-databases.sql (git-ignored) from the secrets: one database, one user and one migrator per service with a database, plus the read-only otel_monitor user for the collector.
 */
export function generateSecrets(root: string): void {
  const secrets = join(root, 'secrets');
  mkdirSync(secrets, { recursive: true });
  const secret = (name: string, make: () => string) => writeOnce(join(secrets, `${name}.txt`), make);

  const kid = secret('jwt_active_kid', () => randomBase64Url(12));
  const signingKeys = secret('jwt_signing_keys', () => signingKeySet(kid));
  secret('jwt_public_keys', () => publicKeySet(signingKeys));
  secret('magic_link_code_pepper', () => randomBase64Url(32));
  secret('gateway_internal_key', () => randomBase64Url(32));
  secret('service_client_secret_scheduler', () => randomBase64Url(32));
  secret('service_client_secret_ordering', () => randomBase64Url(32));
  secret('service_client_secret_reports', () => randomBase64Url(32));
  secret('service_client_secret_payments', () => randomBase64Url(32));
  secret('service_client_secret_customers', () => randomBase64Url(32));
  secret('service_client_secret_booking', () => randomBase64Url(32));
  secret('service_client_secret_staffing', () => randomBase64Url(32));
  secret('service_client_secret_intel', () => randomBase64Url(32));
  secret('service_client_secret_procurement', () => randomBase64Url(32));
  secret('service_client_secret_ops', () => randomBase64Url(32));
  secret('mfa_secret_key', () => randomBase64Url(32));
  secret('service_client_secret_channels', () => randomBase64Url(32));
  secret('service_client_secret_notify', () => randomBase64Url(32));
  secret('service_client_secret_venue', () => randomBase64Url(32));
  secret('service_client_secret_growth', () => randomBase64Url(32));
  secret('service_client_secret_content', () => randomBase64Url(32));
  secret('gift_card_code_secret', () => randomBase64Url(32));
  secret('whatsapp_app_secret', () => randomBase64Url(32));
  secret('whatsapp_verify_token', () => randomBase64Url(32));
  secret('sms_auth_token', () => randomBase64Url(32));
  secret('channels_encryption_key', () => randomBase64Url(32));
  secret('service_client_secret_identity', () => randomBase64Url(32));
  secret('print_token_kitchen', () => randomBase64Url(32));

  const vapid = vapidKeys();
  secret('vapid_public_key', () => vapid.publicKey);
  secret('vapid_private_key', () => vapid.privateKey);

  for (const service of DATABASES) {
    secret(`db_password_${service}`, () => randomBase64Url(24));
    secret(`db_migrator_password_${service}`, () => randomBase64Url(24));
  }

  secret('mysql_root_password', () => randomBase64Url(24));
  secret('db_password_monitor', () => randomBase64Url(24));
  writeDatabasesSql(root);

  for (const service of SERVICES) {
    const example = join(root, 'env', `${service}.env.example`);
    if (!existsSync(example)) throw new Error(`Missing env/${service}.env.example`);
    const target = join(root, 'env', `${service}.env`);
    if (existsSync(target)) addMissingSettings(example, target);
    else copyFileSync(example, target);
  }

  const legacyExample = join(root, 'env', `${LEGACY}.env.example`);
  const legacyTarget = join(root, 'env', `${LEGACY}.env`);
  if (existsSync(legacyExample) && !existsSync(legacyTarget)) copyFileSync(legacyExample, legacyTarget);
}
