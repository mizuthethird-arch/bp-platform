import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Service = {
  profiles?: string[];
  depends_on?: Record<string, { condition: string }>;
  healthcheck?: { test: string[] };
};
const { services } = parse(readFileSync('compose.yaml', 'utf8')) as { services: Record<string, Service> };
const growth = services['growth'] as Service;
const env = readFileSync('env/growth.env.example', 'utf8');
const table = parse(readFileSync('gateway/routes.yaml', 'utf8')) as {
  upstreams: Record<string, { url: string; prefix: string }>;
  routes: { prefix: string; upstream: string; auth: string; exact?: boolean; methods?: string[] }[];
};
const workflow = readFileSync('.github/workflows/e2e.yml', 'utf8');

describe('growth in compose.yaml', () => {
  it('waits for MySQL, RabbitMQ and Valkey, and is healthy only when /readyz answers', () => {
    for (const name of ['mysql', 'rabbitmq', 'valkey']) expect(growth.depends_on?.[name]?.condition).toBe('service_healthy');
    expect(growth.healthcheck?.test.join(' ')).toContain('/readyz');
  });

  it.each(['VENUE_ID', 'VALKEY_URL', 'JWKS_URL', 'JWT_ISSUER', 'CSRF_ALLOWED_ORIGINS'])('sets %s', (name) => {
    expect(env).toMatch(new RegExp(`^${name}=.+`, 'm'));
  });

  it('is the only one with the key of the gift card codes', () => {
    const holders = Object.entries(services).filter(([, service]) => JSON.stringify(service).includes('gift_card_code_secret'));
    expect(holders.map(([name]) => name)).toEqual(['growth']);
    expect(env).toContain('GIFT_CARD_CODE_SECRET_FILE=/run/secrets/gift_card_code_secret');
  });

  it('takes writes from the panel and the public site', () => {
    expect(env).toContain('CSRF_ALLOWED_ORIGINS=https://bp.localhost,https://public.bp.localhost');
  });
});

describe('growth at the gateway', () => {
  it('serves growth under /api/v1', () => {
    expect(table.upstreams['growth']).toEqual({ url: 'http://growth:3000', prefix: '/api/v1' });
  });

  it('sends the stamp card, the loyalty routes, the promo code routes, the ratings, the review requests and the gift cards to growth', () => {
    expect(table.routes.filter((route) => route.upstream === 'growth')).toEqual([
      { prefix: '/me/loyalty', upstream: 'growth', auth: 'customer', exact: true, methods: ['GET'] },
      { prefix: '/loyalty', upstream: 'growth', auth: 'staff' },
      { prefix: '/promotions', upstream: 'growth', auth: 'staff' },
      { prefix: '/orders/quote/promo', upstream: 'growth', auth: 'pub', exact: true, methods: ['POST'] },
      { prefix: '/orders/*/feedback', upstream: 'growth', auth: 'pub', exact: true, methods: ['POST'] },
      { prefix: '/feedback', upstream: 'growth', auth: 'staff' },
      { prefix: '/review-requests/send', upstream: 'growth', auth: 'staff', exact: true, methods: ['POST'] },
      { prefix: '/gift-cards', upstream: 'growth', auth: 'staff' },
      { prefix: '/gift-cards', upstream: 'growth', auth: 'pub', exact: true, methods: ['POST'] },
      { prefix: '/gift-cards/*', upstream: 'growth', auth: 'pub', exact: true, methods: ['GET'] },
      { prefix: '/gift-cards/balance', upstream: 'growth', auth: 'pub', exact: true, methods: ['POST'] },
      { prefix: '/gift-cards/redeem', upstream: 'growth', auth: 'pub', exact: true, methods: ['POST'] },
    ]);
  });
});

describe('growth in the e2e workflow', () => {
  it('clones bp-growth, fills Verdaccio for it and starts it', () => {
    expect(workflow).toMatch(/for repo in .*\bbp-growth\b/);
    expect(workflow).toMatch(/for dir in .*\.\.\/bp-growth\b/);
    expect(workflow).toMatch(/--wait [a-z -]*\bgrowth\b/);
  });
});
