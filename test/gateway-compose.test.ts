import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Service = {
  volumes?: string[];
  secrets?: (string | { source: string })[];
  depends_on?: Record<string, { condition: string }>;
  healthcheck?: { test: string[] };
};
const { services } = parse(readFileSync('compose.yaml', 'utf8')) as { services: Record<string, Service> };
const gateway = services['gateway'] as Service;
const secrets = (gateway.secrets ?? []).map((secret) => (typeof secret === 'string' ? secret : secret.source));
const env = readFileSync('env/gateway.env.example', 'utf8');
const table = parse(readFileSync('gateway/routes.yaml', 'utf8')) as {
  upstreams: Record<string, { url: string; prefix: string }>;
  routes: { prefix: string; upstream: string; auth: string }[];
};

describe('gateway in compose.yaml', () => {
  it('mounts the route table of this repo', () => {
    expect(gateway.volumes).toContain('./gateway/routes.yaml:/app/routes.yaml:ro');
  });

  it('gets the public keys and never the signing keys', () => {
    expect(secrets).toContain('jwt_public_keys');
    expect(secrets).not.toContain('jwt_signing_keys');
  });

  it('waits for the monolith and Valkey and is healthy only when /readyz answers', () => {
    expect(gateway.depends_on?.legacy?.condition).toBe('service_healthy');
    expect(gateway.depends_on?.valkey?.condition).toBe('service_healthy');
    expect(gateway.healthcheck?.test.join(' ')).toContain('/readyz');
  });

  it('is waited for by the e2e runner', () => {
    expect(services['e2e']?.depends_on?.gateway?.condition).toBe('service_healthy');
  });
});

describe('env/gateway.env.example', () => {
  it.each([
    'JWT_PUBLIC_KEYS_FILE=/run/secrets/jwt_public_keys',
    'JWT_ISSUER=bar-praza-api',
    'COOKIE_NAME_PREFIX=__Host-',
    'CSRF_ALLOWED_ORIGINS=https://bp.localhost',
    'VALKEY_URL=redis://valkey:6379',
    'ROUTE_OVERRIDES=',
  ])('sets %s', (line) => {
    expect(env.split('\n')).toContain(line);
  });
});

describe('gateway/routes.yaml', () => {
  it('sends every path to the monolith at the start of the strangler', () => {
    expect(table.upstreams['legacy']).toEqual({ url: 'http://legacy:3000', prefix: '/api/v1' });
    expect(table.routes.every((route) => route.upstream === 'legacy')).toBe(true);
  });

  it.each([
    ['/staff/auth', 'pub'],
    ['/staff/auth/me', 'staff'],
    ['/staff/me', 'staff'],
    ['/venue', 'staff'],
    ['/orders', 'staff'],
    ['/reports', 'staff'],
    ['/console/stream', 'staff'],
  ])('routes %s with auth %s', (prefix, auth) => {
    expect(table.routes).toContainEqual({ prefix, upstream: 'legacy', auth });
  });

  it('names service upstreams with the /v1 prefix', () => {
    for (const [name, upstream] of Object.entries(table.upstreams)) {
      if (name !== 'legacy') expect(upstream).toEqual({ url: `http://${name}:3000`, prefix: '/v1' });
    }
  });
});

describe('docs/strangler.md', () => {
  it('explains the route table and the flip runbook', () => {
    const doc = readFileSync('docs/strangler.md', 'utf8');
    for (const text of ['gateway/routes.yaml', 'ROUTE_OVERRIDES', 'make e2e', 'flip back']) expect(doc).toContain(text);
  });
});
