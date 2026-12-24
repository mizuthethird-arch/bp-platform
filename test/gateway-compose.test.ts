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
  routes: { prefix: string; upstream: string; auth: string; methods?: string[]; exact?: boolean }[];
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
    expect(gateway.depends_on?.identity?.condition).toBe('service_healthy');
    expect(gateway.depends_on?.valkey?.condition).toBe('service_healthy');
    expect(gateway.depends_on?.ordering?.condition).toBe('service_healthy');
    expect(gateway.healthcheck?.test.join(' ')).toContain('/readyz');
  });

  it('is waited for by the e2e runner', () => {
    expect(services['e2e']?.depends_on?.gateway?.condition).toBe('service_healthy');
  });
});

describe('env/gateway.env.example', () => {
  it.each([
    'JWKS_URL=http://identity:3000/.well-known/jwks.json',
    'COOKIE_NAME_PREFIX=__Host-',
    'CSRF_ALLOWED_ORIGINS=https://bp.localhost,https://public.bp.localhost',
    'VALKEY_URL=redis://valkey:6379',
    'ROUTE_OVERRIDES=',
  ])('sets %s', (line) => {
    expect(env.split('\n')).toContain(line);
  });
});

describe('gateway/routes.yaml', () => {
  it('keeps /api/v1 for the monolith and for identity, whose cookie paths are browser paths', () => {
    expect(table.upstreams['legacy']).toEqual({ url: 'http://legacy:3000', prefix: '/api/v1' });
    expect(table.upstreams['identity']).toEqual({ url: 'http://identity:3000', prefix: '/api/v1' });
  });

  it.each([
    ['/staff/auth', 'identity', 'pub'],
    ['/staff/auth/me', 'identity', 'staff'],
    ['/staff/me', 'identity', 'staff'],
    ['/staff', 'identity', 'staff'],
    ['/roles', 'identity', 'staff'],
    ['/devices', 'identity', 'staff'],
    ['/devices/pair', 'identity', 'pub'],
    ['/devices/heartbeat', 'identity', 'pub'],
    ['/venue', 'venue', 'staff'],
    ['/orders', 'ordering', 'staff'],
    ['/staff/orders', 'ordering', 'staff'],
    ['/reports', 'reports', 'staff'],
    ['/exports', 'reports', 'staff'],
    ['/console/stream', 'realtime', 'staff'],
  ])('routes %s to %s with auth %s', (prefix, upstream, auth) => {
    expect(table.routes).toContainEqual({ prefix, upstream, auth });
  });

  it('lets staff read the console board from ordering with GET only', () => {
    expect(table.routes).toContainEqual({ prefix: '/console/orders', upstream: 'ordering', auth: 'staff', methods: ['GET'] });
  });

  it('lets a signed-in screen read the ready numbers from ordering, with GET on that path only', () => {
    const display = table.routes.filter((route) => route.prefix.startsWith('/display'));
    expect(display).toEqual([{ prefix: '/display/ready', upstream: 'ordering', auth: 'staff', exact: true, methods: ['GET'] }]);
  });

  it('sends nothing to the monolith, and keeps it as an upstream to flip back to', () => {
    expect(table.routes.filter((route) => route.upstream === 'legacy')).toEqual([]);
    expect(table.upstreams['legacy']).toEqual({ url: 'http://legacy:3000', prefix: '/api/v1' });
    expect(table.upstreams['reports']).toEqual({ url: 'http://reports:3000', prefix: '/api/v1' });
  });

  it('lets anyone read the bar data, the FAQ and the public status, and nothing else of venue', () => {
    const open = table.routes.filter((route) => route.upstream === 'venue' && route.auth === 'pub');
    expect(open).toEqual([
      { prefix: '/venue', upstream: 'venue', auth: 'pub', exact: true, methods: ['GET'] },
      { prefix: '/venue/public-status', upstream: 'venue', auth: 'pub', exact: true, methods: ['GET'] },
      { prefix: '/venue/public-hours', upstream: 'venue', auth: 'pub', exact: true, methods: ['GET'] },
      { prefix: '/venue/faqs', upstream: 'venue', auth: 'pub', exact: true, methods: ['GET'] },
    ]);
  });

  it('lets anyone read one dish with GET, and keeps every other /products route staff-only', () => {
    const products = table.routes.filter((route) => route.prefix === '/products');
    expect(products).toEqual([
      { prefix: '/products', upstream: 'catalog', auth: 'pub', methods: ['GET'] },
      { prefix: '/products', upstream: 'catalog', auth: 'staff' },
    ]);
  });

  it.each(['POST', 'PATCH', 'PUT', 'DELETE'])('sends %s on /products to staff only, so writes need a staff session', (method) => {
    const route = table.routes.find((item) => item.prefix === '/products' && (!item.methods || item.methods.includes(method)));
    expect(route?.auth).toBe('staff');
  });

  it.each(['/tables', '/demo-codes'])('routes %s to venue for staff', (prefix) => {
    expect(table.routes).toContainEqual({ prefix, upstream: 'venue', auth: 'staff' });
  });

  it.each([
    ['/admin/products', 'staff'],
    ['/admin/daily-features', 'staff'],
    ['/admin/modifier-groups', 'staff'],
    ['/admin/bundles', 'staff'],
    ['/bundles', 'staff'],
    ['/admin/price-rules', 'staff'],
    ['/price-rules', 'staff'],
    ['/products', 'staff'],
    ['/categories', 'staff'],
    ['/daily-features', 'staff'],
    ['/translations', 'staff'],
    ['/menu', 'pub'],
    ['/allergens', 'pub'],
  ])('routes %s to catalog with auth %s', (prefix, auth) => {
    expect(table.routes).toContainEqual({ prefix, upstream: 'catalog', auth });
  });

  it('serves content under /api/v1, the paths of its contract tests', () => {
    expect(table.upstreams['content']).toEqual({ url: 'http://content:3000', prefix: '/api/v1' });
  });

  it('opens only GET of the agenda, the pages and the announcements to anyone, and keeps writes and /content staff-only', () => {
    const open = table.routes.filter((route) => route.upstream === 'content' && route.auth === 'pub');
    expect(open).toEqual([
      { prefix: '/events', upstream: 'content', auth: 'pub', methods: ['GET'] },
      { prefix: '/pages', upstream: 'content', auth: 'pub', methods: ['GET'] },
      { prefix: '/announcements', upstream: 'content', auth: 'pub', methods: ['GET'] },
    ]);
    for (const prefix of ['/events', '/pages', '/announcements', '/content']) {
      expect(table.routes).toContainEqual({ prefix, upstream: 'content', auth: 'staff' });
    }
  });

  it('sends the event image uploads and their confirmation to content, staff-only', () => {
    expect(table.routes).toContainEqual({ prefix: '/media/uploads', upstream: 'content', auth: 'staff' });
  });

  it('sends the saved cards of a customer, the payments, bill, split and comps of an order, the refunds of a payment and the shifts to payments, and keeps the rest of /orders on ordering', () => {
    expect(table.upstreams['payments']).toEqual({ url: 'http://payments:3000', prefix: '/api/v1' });
    const routes = table.routes.filter((route) => route.upstream === 'payments');
    expect(routes).toEqual([
      { prefix: '/me/payment-methods', upstream: 'payments', auth: 'customer' },
      { prefix: '/orders/*/payments', upstream: 'payments', auth: 'staff' },
      { prefix: '/orders/*/bill', upstream: 'payments', auth: 'staff' },
      { prefix: '/orders/*/split', upstream: 'payments', auth: 'staff' },
      { prefix: '/orders/*/comps', upstream: 'payments', auth: 'staff' },
      { prefix: '/payments/*/refunds', upstream: 'payments', auth: 'staff' },
      { prefix: '/shifts', upstream: 'payments', auth: 'staff' },
      { prefix: '/orders/*/payment-intent', upstream: 'payments', auth: 'pub', exact: true, methods: ['POST'] },
      { prefix: '/webhooks/payments', upstream: 'payments', auth: 'pub', methods: ['POST'] },
    ]);
  });

  it('sends stock, suppliers, the shopping list and recipes to inventory, and only the shared list is public', () => {
    expect(table.upstreams['inventory']).toEqual({ url: 'http://inventory:3000', prefix: '/api/v1' });
    const routes = table.routes.filter((route) => route.upstream === 'inventory');
    expect(routes).toEqual([
      { prefix: '/stock', upstream: 'inventory', auth: 'staff' },
      { prefix: '/suppliers', upstream: 'inventory', auth: 'staff' },
      { prefix: '/shopping-list', upstream: 'inventory', auth: 'staff' },
      { prefix: '/products/*/recipe', upstream: 'inventory', auth: 'staff', methods: ['GET', 'PUT'] },
      { prefix: '/share', upstream: 'inventory', auth: 'pub', methods: ['GET'] },
    ]);
  });

  it('sends the Web Push routes to notify, public because notify checks the order token or the session, the alert rules for signed-in staff and the webhooks notify checks by signature', () => {
    expect(table.upstreams['notify']).toEqual({ url: 'http://notify:3000', prefix: '/api/v1' });
    expect(table.routes.filter((route) => route.upstream === 'notify')).toEqual([
      { prefix: '/push/vapid-key', upstream: 'notify', auth: 'pub', exact: true, methods: ['GET'] },
      { prefix: '/push/subscriptions', upstream: 'notify', auth: 'pub', methods: ['POST', 'DELETE'] },
      { prefix: '/alert-rules', upstream: 'notify', auth: 'staff', exact: true, methods: ['GET', 'PUT'] },
      { prefix: '/webhooks/whatsapp', upstream: 'notify', auth: 'pub', exact: true, methods: ['GET', 'POST'] },
      { prefix: '/webhooks/sms/*', upstream: 'notify', auth: 'pub', exact: true, methods: ['POST'] },
    ]);
  });

  it('opens only the two analytics paths of reports, for sending', () => {
    expect(table.routes.filter((route) => route.upstream === 'reports' && route.auth === 'pub')).toEqual([
      { prefix: '/analytics/events', upstream: 'reports', auth: 'pub', exact: true, methods: ['POST'] },
      { prefix: '/analytics/errors', upstream: 'reports', auth: 'pub', exact: true, methods: ['POST'] },
    ]);
  });

  it('does not route /media: photos are served by Caddy from the bucket', () => {
    expect(table.routes.some((route) => route.prefix === '/media')).toBe(false);
  });

  it('serves venue under /api/v1, the paths of its contract tests', () => {
    expect(table.upstreams['venue']).toEqual({ url: 'http://venue:3000', prefix: '/api/v1' });
  });

  it('names the other service upstreams with the /v1 prefix', () => {
    for (const [name, upstream] of Object.entries(table.upstreams)) {
      if (!['legacy', 'identity', 'venue', 'realtime', 'catalog', 'ordering', 'content', 'customers', 'reports', 'payments', 'inventory', 'notify', 'fiscal', 'growth', 'booking', 'staffing', 'hardware', 'intel', 'procurement', 'ops', 'channels'].includes(name)) expect(upstream).toEqual({ url: `http://${name}:3000`, prefix: '/v1' });
    }
  });
});

describe('docs/strangler.md', () => {
  it('explains the route table and the flip runbook', () => {
    const doc = readFileSync('docs/strangler.md', 'utf8');
    for (const text of ['gateway/routes.yaml', 'ROUTE_OVERRIDES', 'make e2e', 'flip back']) expect(doc).toContain(text);
  });
});

describe('pickup slots at the gateway', () => {
  it('are public for reading only', () => {
    expect(table.routes).toContainEqual({ prefix: '/pickup-slots', upstream: 'ordering', auth: 'pub', methods: ['GET'] });
  });
});
