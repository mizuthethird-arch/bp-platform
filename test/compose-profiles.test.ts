import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { SERVICES, SERVICES_WITH_DB } from '../scripts/gen-secrets.ts';

type Secret = string | { source: string; target?: string };
type Service = {
  profiles?: string[];
  build?: { context: string; target: string };
  env_file?: string;
  volumes?: string[];
  secrets?: Secret[];
  depends_on?: Record<string, { condition: string }>;
};
const { services } = parse(readFileSync('compose.yaml', 'utf8')) as { services: Record<string, Service> };

const CORE = ['gateway', 'identity', 'venue', 'realtime', 'catalog', 'ordering', 'payments', 'reports', 'notify', 'customers', 'content', 'ops', 'inventory'];
const FULL = ['fiscal', 'growth', 'booking', 'staffing', 'hardware', 'channels', 'intel', 'procurement'];
const INFRA = ['caddy', 'mysql', 'rabbitmq', 'valkey', 'clickhouse', 'seaweedfs', 'lgtm', 'verdaccio'];

const sources = (service: Service) => (service.secrets ?? []).map((s) => (typeof s === 'string' ? s : s.source));
const mapping = (service: Service) =>
  Object.fromEntries((service.secrets ?? []).map((s) => (typeof s === 'string' ? [s, s] : [s.source, s.target ?? s.source])));

describe('compose.yaml profiles', () => {
  it('splits the 21 services between core and full', () => {
    expect([...CORE, ...FULL].sort()).toEqual([...SERVICES].sort());
  });

  it.each(CORE)('puts %s in the core profile only', (name) => {
    expect(services[name].profiles).toEqual(['core']);
  });

  it.each(FULL)('puts %s in the full profile only', (name) => {
    expect(services[name].profiles).toEqual(['full']);
  });

  it.each(INFRA)('keeps %s in no profile so it starts with both', (name) => {
    expect(services[name].profiles).toBeUndefined();
  });

  it.each(SERVICES)('builds %s from its own repo with the dev target and a hot reload mount', (name) => {
    expect(services[name].build).toEqual({
      context: `../bp-${name}`,
      target: 'dev',
      args: { NPM_REGISTRY: '${NPM_REGISTRY:-http://host.docker.internal:4873}' },
      network: '${BUILD_NETWORK:-default}',
    });
    expect(services[name].env_file).toBe(`env/${name}.env`);
    expect(services[name].volumes).toContain(`../bp-${name}/src:/app/src`);
  });

  it.each(SERVICES)('gives %s the gateway key and waits for RabbitMQ', (name) => {
    expect(sources(services[name])).toContain('gateway_internal_key');
    expect(services[name].depends_on?.rabbitmq.condition).toBe('service_healthy');
  });

  it.each(SERVICES_WITH_DB)('gives %s only its own database secrets and waits for MySQL', (name) => {
    expect(mapping(services[name])).toMatchObject({
      [`db_password_${name}`]: 'db_password',
      [`db_migrator_password_${name}`]: 'db_migrator_password',
    });
    const dbSecrets = sources(services[name]).filter((secret) => secret.startsWith('db_'));
    expect(dbSecrets).toHaveLength(2);
    expect(services[name].depends_on?.mysql.condition).toBe('service_healthy');
  });

  it.each(['gateway', 'realtime'])('gives %s no database secret', (name) => {
    expect(sources(services[name]).filter((secret) => secret.startsWith('db_'))).toEqual([]);
    expect(services[name].depends_on?.mysql).toBeUndefined();
  });

  it('gives the signing keys and the pepper to identity only', () => {
    for (const name of SERVICES) {
      const has = sources(services[name]).includes('jwt_signing_keys');
      expect(has, name).toBe(name === 'identity');
    }
    expect(sources(services.identity)).toEqual(expect.arrayContaining(['jwt_active_kid', 'magic_link_code_pepper']));
  });

  it('gives the VAPID private key to notify only', () => {
    for (const name of SERVICES) {
      expect(sources(services[name]).includes('vapid_private_key'), name).toBe(name === 'notify');
    }
  });
});
