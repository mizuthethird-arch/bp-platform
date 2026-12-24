import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { SERVICES } from './gen-secrets.ts';

const VHOST = 'bp';
const EXCHANGES = 'bp\.(events|retry|dlq)';

/** RabbitMQ's salted SHA-256 password hash: base64(salt + sha256(salt + password)). */
export function passwordHash(password: string, salt: Buffer): string {
  const digest = createHash('sha256').update(Buffer.concat([salt, Buffer.from(password)])).digest();
  return Buffer.concat([salt, digest]).toString('base64');
}

const user = (name: string, tags: string) => ({
  name,
  password_hash: passwordHash(name, createHash('sha256').update(`bp-rabbit-${name}`).digest().subarray(0, 4)),
  hashing_algorithm: 'rabbit_password_hashing_sha256',
  tags,
});

/** Queues a service consumes besides <service>.events: ordering reads the saga replies on ordering.saga and the payment events on ordering.payments. */
const EXTRA_QUEUES: Record<string, string[]> = { ordering: ['saga', 'payments'], payments: ['online'] };

/** A service owns <service>.<queue>, <service>.<queue>.retry.<delay> and <service>.<queue>.dlq for each of its queues. */
function servicePermissions(service: string) {
  const names = ['events', ...(EXTRA_QUEUES[service] ?? [])].join('|');
  const queues = `${service}\.(${names})(\.retry\.[0-9a-z]+|\.dlq)?`;
  const allowed = `^(${EXCHANGES}|${queues})$`;
  return { user: service, vhost: VHOST, configure: `^${queues}$`, write: allowed, read: allowed };
}

const exchange = (name: string, type: string) => ({
  name,
  vhost: VHOST,
  type,
  durable: true,
  auto_delete: false,
  internal: false,
  arguments: {},
});

/** RabbitMQ drops a message of a quorum queue after 20 deliveries, which a consumer reaches in 20 seconds without its database. The consumers count their own retries. */
const keepMessages = { name: 'keep-messages', vhost: VHOST, pattern: '.*', 'apply-to': 'quorum_queues', priority: 0, definition: { 'delivery-limit': -1 } };

/**
 * Builds the RabbitMQ definitions for the dev platform: vhost bp, the exchanges bp.events (topic), bp.retry
 * and bp.dlq (direct), one user per service limited to its own queues, and guest as the dev administrator.
 * Dev only: each service's password is its own name.
 */
export function buildDefinitions() {
  return {
    users: [...SERVICES.map((service) => user(service, '')), user('guest', 'administrator')],
    vhosts: [{ name: VHOST }],
    permissions: [
      ...SERVICES.map(servicePermissions),
      { user: 'guest', vhost: VHOST, configure: '.*', write: '.*', read: '.*' },
    ],
    exchanges: [exchange('bp.events', 'topic'), exchange('bp.retry', 'direct'), exchange('bp.dlq', 'direct')],
    policies: [keepMessages],
  };
}

export function writeDefinitions(path = 'rabbitmq/definitions.json'): void {
  writeFileSync(path, `${JSON.stringify(buildDefinitions(), null, 2)}\n`);
}
