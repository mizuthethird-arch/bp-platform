import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Service = {
  depends_on?: Record<string, { condition: string }>;
  healthcheck?: { test: string[] };
};
const { services } = parse(readFileSync('compose.yaml', 'utf8')) as { services: Record<string, Service> };
const customers = services['customers'] as Service;
const env = readFileSync('env/customers.env.example', 'utf8');
const table = parse(readFileSync('gateway/routes.yaml', 'utf8')) as {
  upstreams: Record<string, { url: string; prefix: string }>;
  routes: { prefix: string; upstream: string; auth: string }[];
};

describe('customers in compose.yaml', () => {
  it('waits for valkey, which lists the ended staff sessions', () => {
    expect(customers.depends_on?.valkey?.condition).toBe('service_healthy');
  });

  it('is healthy only when /readyz answers', () => {
    expect(customers.healthcheck?.test.join(' ')).toContain('/readyz');
  });

  it.each(['VENUE_ID', 'VALKEY_URL', 'JWKS_URL', 'JWT_ISSUER', 'CUSTOMER_PHONE_PEPPER'])('sets %s', (name) => {
    expect(env).toMatch(new RegExp(`^${name}=.+`, 'm'));
  });

  it.each(['payments', 'notify', 'growth', 'booking', 'channels'])('knows where %s is, to put its data in the export', (name) => {
    expect(env).toContain(`${name.toUpperCase()}_URL=http://${name}:3000`);
  });

  it('uses a phone pepper of at least 32 characters', () => {
    const pepper = /^CUSTOMER_PHONE_PEPPER=(.+)$/m.exec(env)?.[1] ?? '';
    expect(pepper.length).toBeGreaterThanOrEqual(32);
  });
});

describe('customers at the gateway', () => {
  it('serves customers under /api/v1, the paths of its contract', () => {
    expect(table.upstreams['customers']).toEqual({ url: 'http://customers:3000', prefix: '/api/v1' });
  });

  it('keeps the customer list staff-only and the choices, consents and data requests behind their own sign-in', () => {
    const routes = table.routes.filter((route) => route.upstream === 'customers');
    expect(routes).toEqual([
      { prefix: '/me/preferences', upstream: 'customers', auth: 'customer' },
      { prefix: '/me/consents', upstream: 'customers', auth: 'customer' },
      { prefix: '/me/data-export', upstream: 'customers', auth: 'customer', exact: true, methods: ['POST'] },
      { prefix: '/data-exports', upstream: 'customers', auth: 'pub', methods: ['GET'] },
      { prefix: '/data-requests', upstream: 'customers', auth: 'staff' },
      { prefix: '/customers', upstream: 'customers', auth: 'staff' },
    ]);
  });
});
