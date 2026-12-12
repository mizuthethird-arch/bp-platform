import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Service = {
  profiles?: string[];
  depends_on?: Record<string, { condition: string }>;
  healthcheck?: { test: string[]; retries: number };
};
const { services } = parse(readFileSync('compose.yaml', 'utf8')) as { services: Record<string, Service> };
const inventory = services['inventory'] as Service;
const env = readFileSync('env/inventory.env.example', 'utf8');

describe('inventory in compose.yaml', () => {
  it('starts with the core profile, its migrate job too', () => {
    expect(inventory.profiles).toEqual(['core']);
    expect(services['inventory-migrate']?.profiles).toEqual(['core']);
  });

  it('is healthy only when /readyz answers, so MySQL and RabbitMQ are up', () => {
    expect(inventory.healthcheck?.test.join(' ')).toContain('/readyz');
    expect(inventory.healthcheck?.retries).toBeGreaterThan(0);
  });

  it('waits for Valkey, where the session denylist lives', () => {
    expect(inventory.depends_on?.['valkey']?.condition).toBe('service_healthy');
  });
});

describe('env/inventory.env.example', () => {
  it.each([
    'JWKS_URL=http://identity:3000/.well-known/jwks.json',
    'JWT_ISSUER=https://identity.barpraza.test',
    'CSRF_ALLOWED_ORIGINS=https://bp.localhost',
    'VALKEY_URL=redis://valkey:6379',
    'CATALOG_URL=http://catalog:3000',
    'OPS_URL=http://ops:3000',
  ])('sets %s', (line) => {
    expect(env.split('\n')).toContain(line);
  });
});
