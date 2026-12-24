import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Route = { prefix: string; upstream: string; auth: string };
const { services } = parse(readFileSync('compose.yaml', 'utf8')) as {
  services: Record<string, { secrets?: (string | { source: string })[] }>;
};
const env = readFileSync('env/ops.env.example', 'utf8');
const identityEnv = readFileSync('env/identity.env.example', 'utf8');
const table = parse(readFileSync('gateway/routes.yaml', 'utf8')) as {
  upstreams: Record<string, { url: string; prefix: string }>;
  routes: Route[];
};

describe('ops, which asks for approvals', () => {
  it('has its own client secret and knows the services that do what was approved', () => {
    expect(services['ops']?.secrets).toContain('service_client_secret_ops');
    for (const line of [
      'IDENTITY_URL=http://identity:3000',
      'ORDERING_URL=http://ordering:3000',
      'PAYMENTS_URL=http://payments:3000',
      'SERVICE_CLIENT_SECRET_FILE=/run/secrets/service_client_secret_ops',
      'CSRF_ALLOWED_ORIGINS=https://bp.localhost',
    ]) {
      expect(env).toContain(line);
    }
  });

  it('may check a PIN, read an order total, cancel an order, move its status and comp it, and nothing else', () => {
    const clients = identityEnv.match(/^SERVICE_CLIENT_SCOPES=(.+)$/m)?.[1]?.split(',') ?? [];
    expect(clients.filter((client) => client.startsWith('ops='))).toEqual([
      'ops=staff.read staff.pin orders.total orders.cancel orders.status payments.comp',
    ]);
  });

  it('serves the approvals, the audit log, the flags and the nightly jobs to signed-in staff only', () => {
    expect(table.upstreams['ops']).toEqual({ url: 'http://ops:3000', prefix: '/api/v1' });
    expect(table.routes.filter((route) => route.upstream === 'ops')).toEqual([
      { prefix: '/approvals', upstream: 'ops', auth: 'staff' },
      { prefix: '/audit-log', upstream: 'ops', auth: 'staff', exact: true, methods: ['GET'] },
      { prefix: '/feature-flags', upstream: 'ops', auth: 'staff', exact: true, methods: ['GET'] },
      { prefix: '/feature-flags/*', upstream: 'ops', auth: 'staff', exact: true, methods: ['PATCH'] },
      { prefix: '/jobs', upstream: 'ops', auth: 'staff', exact: true, methods: ['GET'] },
      { prefix: '/jobs/close-business-day', upstream: 'ops', auth: 'staff', exact: true, methods: ['POST'] },
      { prefix: '/sync', upstream: 'ops', auth: 'staff', exact: true, methods: ['POST'] },
    ]);
  });
});

describe('the second factor of staff at the gateway', () => {
  it('sends the authenticator app and the passkeys of staff to identity, not to the customer account', () => {
    for (const prefix of ['/me/mfa', '/me/passkeys']) {
      expect(table.routes).toContainEqual({ prefix, upstream: 'identity', auth: 'staff' });
    }
  });
});
