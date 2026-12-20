import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Service = {
  profiles?: string[];
  depends_on?: Record<string, { condition: string }>;
  healthcheck?: { test: string[] };
};
const { services } = parse(readFileSync('compose.yaml', 'utf8')) as { services: Record<string, Service> };
const fiscal = services['fiscal'] as Service;
const env = readFileSync('env/fiscal.env.example', 'utf8');
const table = parse(readFileSync('gateway/routes.yaml', 'utf8')) as {
  upstreams: Record<string, { url: string; prefix: string }>;
  routes: { prefix: string; upstream: string; auth: string }[];
};

describe('fiscal in compose.yaml', () => {
  it('waits for MySQL, RabbitMQ and the AEAT mock', () => {
    for (const name of ['mysql', 'rabbitmq', 'wiremock']) expect(fiscal.depends_on?.[name]?.condition).toBe('service_healthy');
  });

  it('is healthy only when /readyz answers', () => {
    expect(fiscal.healthcheck?.test.join(' ')).toContain('/readyz');
  });

  it.each(['VENUE_ID', 'ISSUER_NIF', 'ISSUER_NAME', 'AEAT_URL', 'AEAT_QR_URL', 'ACCOUNTING_URL', 'SUBMIT_POLL_MS', 'JWKS_URL', 'JWT_ISSUER', 'CSRF_ALLOWED_ORIGINS'])(
    'sets %s',
    (name) => {
      expect(env).toMatch(new RegExp(`^${name}=.+`, 'm'));
    },
  );

  it('sends the records to the AEAT mock path that WireMock answers', () => {
    expect(env).toContain('AEAT_URL=http://wiremock:8080/aeat/wlpl/TIKE-CONT/ws/SistemaFacturacion/VerifactuSOAP');
  });
});

describe('fiscal at the gateway', () => {
  it('serves fiscal under /api/v1, the paths of its contract', () => {
    expect(table.upstreams['fiscal']).toEqual({ url: 'http://fiscal:3000', prefix: '/api/v1' });
  });

  it('keeps every fiscal route staff-only', () => {
    expect(table.routes.filter((route) => route.upstream === 'fiscal')).toEqual([
      { prefix: '/orders/*/invoice', upstream: 'fiscal', auth: 'staff' },
      { prefix: '/invoices', upstream: 'fiscal', auth: 'staff' },
      { prefix: '/z-reports', upstream: 'fiscal', auth: 'staff' },
      { prefix: '/accounting', upstream: 'fiscal', auth: 'staff' },
    ]);
  });
});
