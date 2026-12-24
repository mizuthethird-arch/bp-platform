import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SERVICES } from '../scripts/gen-secrets.ts';
import { buildDefinitions, passwordHash, writeDefinitions } from '../scripts/gen-rabbit-definitions.ts';

const file = JSON.parse(readFileSync('rabbitmq/definitions.json', 'utf8'));
const compose = readFileSync('compose.yaml', 'utf8');

const permissionsOf = (service: string) =>
  file.permissions.find((p: { user: string; vhost: string }) => p.user === service && p.vhost === 'bp');
const allows = (pattern: string, name: string) => new RegExp(pattern).test(name);

describe('rabbitmq/definitions.json', () => {
  it('is the output of the generator', () => {
    expect(file).toEqual(buildDefinitions());
  });

  it('has the vhost bp with the durable topic exchange bp.events and the retry and DLQ exchanges', () => {
    expect(file.vhosts).toEqual([{ name: 'bp' }]);
    const byName = Object.fromEntries(file.exchanges.map((e: { name: string }) => [e.name, e]));
    expect(byName['bp.events']).toMatchObject({ vhost: 'bp', type: 'topic', durable: true });
    expect(byName['bp.retry']).toMatchObject({ vhost: 'bp', type: 'direct', durable: true });
    expect(byName['bp.dlq']).toMatchObject({ vhost: 'bp', type: 'direct', durable: true });
  });

  it('never drops a message that is delivered many times while a database is down', () => {
    expect(file.policies).toEqual([{ name: 'keep-messages', vhost: 'bp', pattern: '.*', 'apply-to': 'quorum_queues', priority: 0, definition: { 'delivery-limit': -1 } }]);
  });

  it('has one user per service and the dev admin guest', () => {
    const names = file.users.map((u: { name: string }) => u.name);
    for (const service of SERVICES) expect(names).toContain(service);
    expect(names).toContain('guest');
    expect(names).toHaveLength(SERVICES.length + 1);
    expect(file.users.find((u: { name: string }) => u.name === 'guest').tags).toBe('administrator');
  });

  it.each(SERVICES)('limits %s to its own queues', (service) => {
    const { configure, write, read } = permissionsOf(service);
    const own = [`${service}.events`, `${service}.events.dlq`, `${service}.events.retry.1s`, `${service}.events.retry.5m`];
    for (const name of own) {
      expect(allows(configure, name)).toBe(true);
      expect(allows(write, name)).toBe(true);
      expect(allows(read, name)).toBe(true);
    }
    const other = SERVICES.find((s) => s !== service) as string;
    for (const name of [`${other}.events`, `${other}.events.dlq`, `${service}x.events`, `x${service}.events`]) {
      expect(allows(configure, name)).toBe(false);
      expect(allows(write, name)).toBe(false);
      expect(allows(read, name)).toBe(false);
    }
    expect(allows(configure, 'bp.events')).toBe(false);
  });

  it('lets ordering own the saga reply queue ordering.saga with its retry and dlq queues', () => {
    const { configure, write, read } = permissionsOf('ordering');
    for (const name of ['ordering.saga', 'ordering.saga.dlq', 'ordering.saga.retry.10s']) {
      expect(allows(configure, name)).toBe(true);
      expect(allows(write, name)).toBe(true);
      expect(allows(read, name)).toBe(true);
    }
    expect(allows(configure, 'ordering.sagax')).toBe(false);
    for (const service of SERVICES.filter((s) => s !== 'ordering')) {
      expect(allows(configure, `${service}.saga`)).toBe(false);
    }
  });

  it('lets ordering own the payment events queue ordering.payments with its retry and dlq queues', () => {
    const { configure, write, read } = permissionsOf('ordering');
    for (const name of ['ordering.payments', 'ordering.payments.dlq', 'ordering.payments.retry.10s']) {
      expect(allows(configure, name)).toBe(true);
      expect(allows(write, name)).toBe(true);
      expect(allows(read, name)).toBe(true);
    }
    expect(allows(configure, 'ordering.paymentsx')).toBe(false);
    for (const service of SERVICES.filter((s) => s !== 'ordering')) {
      expect(allows(configure, `${service}.payments`)).toBe(false);
    }
  });

  it('lets payments own the online payment queue payments.online with its retry and dlq queues', () => {
    const { configure, write, read } = permissionsOf('payments');
    for (const name of ['payments.online', 'payments.online.dlq', 'payments.online.retry.10s']) {
      expect(allows(configure, name)).toBe(true);
      expect(allows(write, name)).toBe(true);
      expect(allows(read, name)).toBe(true);
    }
    expect(allows(configure, 'payments.onlinex')).toBe(false);
    for (const service of SERVICES.filter((s) => s !== 'payments')) {
      expect(allows(configure, `${service}.online`)).toBe(false);
    }
  });

  it.each(SERVICES)('lets %s publish to bp.events, bp.retry and bp.dlq and read from them to bind', (service) => {
    const { write, read } = permissionsOf(service);
    for (const exchange of ['bp.events', 'bp.retry', 'bp.dlq']) {
      expect(allows(write, exchange)).toBe(true);
      expect(allows(read, exchange)).toBe(true);
    }
  });

  it('gives guest full access to the bp vhost', () => {
    expect(permissionsOf('guest')).toMatchObject({ configure: '.*', write: '.*', read: '.*' });
  });

  it('stores only salted hashes, never plain passwords', () => {
    for (const user of file.users) {
      expect(user.password).toBeUndefined();
      expect(user.hashing_algorithm).toBe('rabbit_password_hashing_sha256');
    }
  });
});

describe('passwordHash', () => {
  it('is base64(salt + sha256(salt + password)) with a 4 byte salt', () => {
    const hash = Buffer.from(passwordHash('secret', Buffer.from('abcd')), 'base64');
    expect(hash.subarray(0, 4).toString()).toBe('abcd');
    expect(hash.subarray(4).equals(createHash('sha256').update(Buffer.from('abcdsecret')).digest())).toBe(true);
  });
});

describe('compose.yaml', () => {
  it('mounts the definitions into RabbitMQ and loads them at startup', () => {
    expect(compose).toContain('./rabbitmq/definitions.json:/etc/rabbitmq/definitions.json:ro');
    expect(compose).toContain('load_definitions');
  });
});

describe('writeDefinitions', () => {
  it('writes the definitions as JSON to the given path', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'bp-rabbit-')), 'definitions.json');
    writeDefinitions(path);
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(buildDefinitions());
  });
});
