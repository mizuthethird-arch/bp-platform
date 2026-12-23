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
const staffing = services['staffing'] as Service;
const envOf = (name: string) => readFileSync(`env/${name}.env.example`, 'utf8').split('\n');
const table = parse(readFileSync('gateway/routes.yaml', 'utf8')) as {
  upstreams: Record<string, { url: string; prefix: string }>;
  routes: { prefix: string; upstream: string; auth: string; exact?: boolean; methods?: string[] }[];
};
const workflow = readFileSync('.github/workflows/e2e.yml', 'utf8');
const { steps } = (parse(workflow) as { jobs: { e2e: { steps: Step[] } } }).jobs.e2e;
const SECRET = 'service_client_secret_staffing';

describe('staffing in compose.yaml', () => {
  it('waits for MySQL, RabbitMQ and Valkey, and is healthy only when /readyz answers', () => {
    for (const name of ['mysql', 'rabbitmq', 'valkey']) expect(staffing.depends_on?.[name]?.condition).toBe('service_healthy');
    expect(staffing.healthcheck?.test.join(' ')).toContain('/readyz');
  });

  it('shares its client secret with identity only, and the migrate job does not get it', () => {
    const holders = Object.entries(services)
      .filter(([, service]) => JSON.stringify(service.secrets ?? []).includes(SECRET))
      .map(([name]) => name);
    expect(holders.sort()).toEqual(['identity', 'staffing']);
    expect(secrets[SECRET]?.file).toBe(`./secrets/${SECRET}.txt`);
  });

  it.each([
    'IDENTITY_URL=http://identity:3000',
    `SERVICE_CLIENT_SECRET_FILE=/run/secrets/${SECRET}`,
    'VALKEY_URL=redis://valkey:6379',
    'JWKS_URL=http://identity:3000/.well-known/jwks.json',
    'JWT_ISSUER=https://identity.barpraza.test',
    'CSRF_ALLOWED_ORIGINS=https://bp.localhost',
    'PANEL_URL=https://bp.localhost',
  ])('sets %s', (line) => {
    expect(envOf('staffing')).toContain(line);
  });

  it('answers for the same venue as booking', () => {
    const venueOf = (name: string) => envOf(name).find((line) => line.startsWith('VENUE_ID='));
    expect(venueOf('staffing')).toBeDefined();
    expect(venueOf('staffing')).toBe(venueOf('booking'));
  });

  it('may only read the staff and check a PIN at identity', () => {
    const scopes = envOf('identity').find((line) => line.startsWith('SERVICE_CLIENT_SCOPES='))?.replace('SERVICE_CLIENT_SCOPES=', '').split(',') ?? [];
    expect(scopes.filter((client) => client.startsWith('staffing='))).toEqual(['staffing=staff.read staff.pin']);
    const readers = scopes.filter((client) => /staff\.(read|pin)/.test(client)).map((client) => client.split('=')[0]);
    expect(readers).toEqual(['staffing', 'ops']);
  });
});

describe('staffing at the gateway', () => {
  it('serves staffing under /api/v1', () => {
    expect(table.upstreams['staffing']).toEqual({ url: 'http://staffing:3000', prefix: '/api/v1' });
  });

  it('opens the time clock, the rota and the tips to signed-in staff, and only a calendar feed to anyone', () => {
    expect(table.routes.filter((route) => route.upstream === 'staffing')).toEqual([
      { prefix: '/timeclock', upstream: 'staffing', auth: 'staff' },
      { prefix: '/rota', upstream: 'staffing', auth: 'staff', exact: true },
      { prefix: '/rota/calendar/*', upstream: 'staffing', auth: 'pub', exact: true, methods: ['GET'] },
      { prefix: '/me/rota', upstream: 'staffing', auth: 'staff' },
      { prefix: '/me/tips', upstream: 'staffing', auth: 'staff', exact: true, methods: ['GET'] },
      { prefix: '/tips', upstream: 'staffing', auth: 'staff' },
    ]);
  });

  it('never routes an internal path', () => {
    expect(table.routes.filter((route) => route.prefix.startsWith('/internal'))).toEqual([]);
  });
});

describe('staffing in the e2e workflow', () => {
  const run = (text: string) => steps.find((step) => step.run?.includes(text))?.run ?? '';

  it('is cloned, seeded and started with the other services', () => {
    expect(run('git clone')).toMatch(/for repo in .*\bbp-staffing\b/);
    expect(run('seed-verdaccio.sh')).toMatch(/for dir in .*\.\.\/bp-staffing\b/);
    expect(run('--wait fiscal')).toMatch(/--wait fiscal growth booking staffing /);
  });
});
