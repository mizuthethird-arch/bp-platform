import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Service = {
  profiles?: string[];
  depends_on?: Record<string, { condition: string }>;
  healthcheck?: { test: string[] };
  secrets?: string[];
};
const { services } = parse(readFileSync('compose.yaml', 'utf8')) as { services: Record<string, Service> };
const fiscal = services['fiscal'] as Service;
const env = readFileSync('env/fiscal.env.example', 'utf8');
const table = parse(readFileSync('gateway/routes.yaml', 'utf8')) as {
  upstreams: Record<string, { url: string; prefix: string }>;
  routes: { prefix: string; upstream: string; auth: string }[];
};

describe('fiscal in compose.yaml', () => {
  it('waits for MySQL, RabbitMQ, the object storage and the AEAT mock', () => {
    for (const name of ['mysql', 'rabbitmq', 'wiremock', 'seaweedfs']) expect(fiscal.depends_on?.[name]?.condition).toBe('service_healthy');
  });

  it('is healthy only when /readyz answers', () => {
    expect(fiscal.healthcheck?.test.join(' ')).toContain('/readyz');
  });

  it.each(['VENUE_ID', 'ISSUER_NIF', 'ISSUER_NAME', 'AEAT_URL', 'AEAT_QR_URL', 'ACCOUNTING_URL', 'A3_COMPANY_CODE', 'SUBMIT_POLL_MS', 'JWKS_URL', 'JWT_ISSUER', 'CSRF_ALLOWED_ORIGINS'])(
    'sets %s',
    (name) => {
      expect(env).toMatch(new RegExp(`^${name}=.+`, 'm'));
    },
  );

  it.each([
    'PROVIDER_ACCOUNTING=file',
    'S3_ENDPOINT=http://seaweedfs:8333',
    'S3_PUBLIC_ENDPOINT=http://127.0.0.1:8333',
    'S3_BUCKET=bp-exports',
    'S3_ACCESS_KEY=bp-fiscal',
    'S3_SECRET_KEY=bp-fiscal-dev-only',
  ])('writes the accounting files to the bucket with %s', (line) => {
    expect(env.split('\n')).toContain(line);
  });

  it('takes UPDATE and DELETE on the invoices and their records away before the service starts', () => {
    const grants = services['fiscal-grants'] as Service;
    expect(grants.profiles).toEqual(fiscal.profiles);
    expect(grants.secrets).toEqual(['mysql_root_password']);
    expect(grants.depends_on).toEqual({ 'fiscal-migrate': { condition: 'service_completed_successfully' } });
    expect(fiscal.depends_on?.['fiscal-grants']).toEqual({ condition: 'service_completed_successfully' });
    const script = readFileSync('scripts/fiscal-grants.sh', 'utf8');
    expect(script).toContain("REVOKE IF EXISTS UPDATE, DELETE, ");
    expect(script).toContain("NOT IN ('invoices', 'verifactu_records')");
  });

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
