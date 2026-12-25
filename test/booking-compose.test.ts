import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Service = {
  secrets?: (string | { source: string; target?: string })[];
  depends_on?: Record<string, { condition: string }>;
  healthcheck?: { test: string[] };
};
type Step = { run?: string };

const { services, secrets } = parse(readFileSync('compose.yaml', 'utf8')) as {
  services: Record<string, Service>;
  secrets: Record<string, { file: string }>;
};
const booking = services['booking'] as Service;
const env = readFileSync('env/booking.env.example', 'utf8').split('\n');
const table = parse(readFileSync('gateway/routes.yaml', 'utf8')) as {
  upstreams: Record<string, { url: string; prefix: string }>;
  routes: { prefix: string; upstream: string; auth: string; exact?: boolean; methods?: string[] }[];
};
const workflow = readFileSync('.github/workflows/e2e.yml', 'utf8');
const { steps } = (parse(workflow) as { jobs: { e2e: { steps: Step[] } } }).jobs.e2e;
const SECRET = 'service_client_secret_booking';

describe('booking in compose.yaml', () => {
  it('waits for MySQL, RabbitMQ and Valkey, and is healthy only when /readyz answers', () => {
    for (const name of ['mysql', 'rabbitmq', 'valkey']) expect(booking.depends_on?.[name]?.condition).toBe('service_healthy');
    expect(booking.healthcheck?.test.join(' ')).toContain('/readyz');
  });

  it('shares its client secret with identity only, and the migrate job does not get it', () => {
    const holders = Object.entries(services)
      .filter(([, service]) => JSON.stringify(service.secrets ?? []).includes(SECRET))
      .map(([name]) => name);
    expect(holders.sort()).toEqual(['booking', 'identity']);
    expect(secrets[SECRET]?.file).toBe(`./secrets/${SECRET}.txt`);
  });

  it.each([
    'VENUE_URL=http://venue:3000',
    'IDENTITY_URL=http://identity:3000',
    `SERVICE_CLIENT_SECRET_FILE=/run/secrets/${SECRET}`,
    'PUBLIC_SITE_URL=https://public.bp.localhost',
    'VALKEY_URL=redis://valkey:6379',
    'JWKS_URL=http://identity:3000/.well-known/jwks.json',
    'JWT_ISSUER=https://identity.barpraza.test',
    'CSRF_ALLOWED_ORIGINS=https://bp.localhost',
    'CONTENT_URL=http://content:3000',
    'NOTIFY_URL=http://notify:3000',
  ])('sets %s', (line) => {
    expect(env).toContain(line);
  });

  it('answers for the same venue as growth', () => {
    const venueOf = (name: string) => /^VENUE_ID=(.+)$/m.exec(readFileSync(`env/${name}.env.example`, 'utf8'))?.[1];
    expect(venueOf('booking')).toBeDefined();
    expect(venueOf('booking')).toBe(venueOf('growth'));
  });

  it('is known to ordering', () => {
    expect(readFileSync('env/ordering.env.example', 'utf8').split('\n')).toContain('BOOKING_URL=http://booking:3000');
  });
});

describe('booking at the gateway', () => {
  it('serves booking under /api/v1', () => {
    expect(table.upstreams['booking']).toEqual({ url: 'http://booking:3000', prefix: '/api/v1' });
  });

  it('opens the read of a QR, a reservation, the sign-up for an event and the waitlist to anyone, and keeps the rest for staff', () => {
    expect(table.routes.filter((route) => route.upstream === 'booking')).toEqual([
      { prefix: '/tables/*/qr', upstream: 'booking', auth: 'staff', exact: true, methods: ['POST'] },
      { prefix: '/qr/*', upstream: 'booking', auth: 'pub', exact: true, methods: ['GET'] },
      { prefix: '/reservations', upstream: 'booking', auth: 'staff' },
      { prefix: '/reservations', upstream: 'booking', auth: 'pub', exact: true, methods: ['POST'] },
      { prefix: '/reservations/availability', upstream: 'booking', auth: 'pub', exact: true, methods: ['GET'] },
      { prefix: '/events/*/rsvp', upstream: 'booking', auth: 'pub', exact: true, methods: ['GET', 'POST'] },
      { prefix: '/events/*/rsvp/*', upstream: 'booking', auth: 'pub', exact: true, methods: ['DELETE'] },
      { prefix: '/events/*/rsvps', upstream: 'booking', auth: 'staff', exact: true, methods: ['GET'] },
      { prefix: '/waitlist', upstream: 'booking', auth: 'staff' },
      { prefix: '/waitlist', upstream: 'booking', auth: 'pub', exact: true, methods: ['POST'] },
    ]);
  });

  it('sends the orders, the bill and the calls of a QR to ordering', () => {
    expect(table.routes.filter((route) => route.prefix.startsWith('/qr/') && route.upstream !== 'booking')).toEqual([
      { prefix: '/qr/*/orders', upstream: 'ordering', auth: 'pub', exact: true, methods: ['POST'] },
      { prefix: '/qr/*/bill', upstream: 'ordering', auth: 'pub', exact: true, methods: ['GET'] },
      { prefix: '/qr/*/calls', upstream: 'ordering', auth: 'pub', exact: true, methods: ['POST'] },
    ]);
  });

  it('never routes an internal path', () => {
    expect(table.routes.filter((route) => route.prefix.startsWith('/internal'))).toEqual([]);
  });
});

describe('booking in the e2e workflow', () => {
  const run = (text: string) => steps.find((step) => step.run?.includes(text))?.run ?? '';

  it('is cloned, seeded and started with the other services', () => {
    expect(run('git clone')).toMatch(/for repo in .*\bbp-booking\b/);
    expect(run('seed-verdaccio.sh')).toMatch(/for dir in .*\.\.\/bp-booking\b/);
    expect(run('make up-full')).toBe('make up-full');
  });

  it('needs no token to read the public repos', () => {
    expect(workflow).not.toContain('BP_READ_TOKEN');
  });
});
