import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Service = {
  profiles?: string[];
  build?: object;
  command?: string[];
  env_file?: string;
  environment?: Record<string, string | number>;
  mem_limit?: string;
  secrets?: (string | { source: string; target?: string })[];
  depends_on?: Record<string, { condition: string }>;
  healthcheck?: { test: string[] };
};
type Step = { run?: string };

const { services, secrets } = parse(readFileSync('compose.yaml', 'utf8')) as {
  services: Record<string, Service>;
  secrets: Record<string, { file: string }>;
};
const hardware = services['hardware'] as Service;
const bridge = services['print-bridge'];
const env = readFileSync('env/hardware.env.example', 'utf8').split('\n');
const table = parse(readFileSync('gateway/routes.yaml', 'utf8')) as {
  upstreams: Record<string, { url: string; prefix: string }>;
  routes: { prefix: string; upstream: string; auth: string; exact?: boolean; methods?: string[]; stream?: boolean }[];
};
const { steps } = (parse(readFileSync('.github/workflows/e2e.yml', 'utf8')) as { jobs: { e2e: { steps: Step[] } } }).jobs.e2e;
const SECRET = 'print_token_kitchen';

const sources = (service?: Service) => (service?.secrets ?? []).map((secret) => (typeof secret === 'string' ? secret : secret.source));

describe('hardware in compose.yaml', () => {
  it('waits for MySQL, RabbitMQ and Valkey, and is healthy only when /readyz answers', () => {
    for (const name of ['mysql', 'rabbitmq', 'valkey']) expect(hardware.depends_on?.[name]?.condition).toBe('service_healthy');
    expect(hardware.healthcheck?.test.join(' ')).toContain('/readyz');
  });

  it.each([
    'VALKEY_URL=redis://valkey:6379',
    'JWKS_URL=http://identity:3000/.well-known/jwks.json',
    'JWT_ISSUER=https://identity.barpraza.test',
    'CSRF_ALLOWED_ORIGINS=https://bp.localhost',
    `SEED_PRINT_TOKEN_FILE=/run/secrets/${SECRET}`,
  ])('sets %s', (line) => {
    expect(env).toContain(line);
  });

  it('answers for the same venue as booking', () => {
    const venueOf = (name: string) => /^VENUE_ID=(.+)$/m.exec(readFileSync(`env/${name}.env.example`, 'utf8'))?.[1];
    expect(venueOf('hardware')).toBeDefined();
    expect(venueOf('hardware')).toBe(venueOf('booking'));
  });
});

describe('print-bridge in compose.yaml', () => {
  it('runs the bridge of bp-hardware in the full profile, with a memory limit', () => {
    expect(bridge?.profiles).toEqual(['full']);
    expect(bridge?.build).toEqual(hardware.build);
    expect(bridge?.command).toEqual(['node_modules/.bin/tsx', 'bridge/main.ts']);
    expect(bridge?.mem_limit).toMatch(/^\d+m$/);
  });

  it('calls hardware through the gateway and prints on the kitchen printer of the simulator', () => {
    const settings = Object.fromEntries(Object.entries(bridge?.environment ?? {}).map(([name, value]) => [name, String(value)]));
    expect(settings).toEqual({
      HARDWARE_URL: 'http://gateway:3000/api/v1',
      PRINTER_HOST: 'printer-sim',
      PRINTER_PORT: '9101',
      PRINT_TOKEN_FILE: `/run/secrets/${SECRET}`,
    });
    expect(bridge?.env_file).toBeUndefined();
  });

  it('holds the print token and no other secret', () => {
    expect(sources(bridge)).toEqual([SECRET]);
  });
});

describe('the kitchen print token', () => {
  it('is held by hardware and print-bridge only, and the migrate job does not get it', () => {
    const holders = Object.entries(services)
      .filter(([, service]) => sources(service).includes(SECRET))
      .map(([name]) => name);
    expect(holders.sort()).toEqual(['hardware', 'print-bridge']);
    expect(secrets[SECRET]?.file).toBe(`./secrets/${SECRET}.txt`);
  });
});

describe('hardware at the gateway', () => {
  it('serves hardware under /api/v1', () => {
    expect(table.upstreams['hardware']).toEqual({ url: 'http://hardware:3000', prefix: '/api/v1' });
  });

  it('keeps the printers and the stations for staff and opens only the two routes of the bridge, which hardware checks by token', () => {
    expect(table.routes.filter((route) => route.upstream === 'hardware')).toEqual([
      { prefix: '/stations', upstream: 'hardware', auth: 'staff' },
      { prefix: '/printers', upstream: 'hardware', auth: 'staff' },
      { prefix: '/print-jobs/next', upstream: 'hardware', auth: 'pub', exact: true, methods: ['GET'], stream: true },
      { prefix: '/print-jobs/*/ack', upstream: 'hardware', auth: 'pub', exact: true, methods: ['POST'] },
    ]);
  });
});

describe('hardware in the e2e workflow', () => {
  const run = (text: string) => steps.find((step) => step.run?.includes(text))?.run ?? '';

  it('is cloned, seeded and started with the print bridge', () => {
    expect(run('git clone')).toMatch(/for repo in .*\bbp-hardware\b/);
    expect(run('seed-verdaccio.sh')).toMatch(/for dir in .*\.\.\/bp-hardware\b/);
    const start = /--wait ([a-z -]+)/.exec(run('--wait fiscal'))?.[1]?.split(' ') ?? [];
    expect(start).toEqual(expect.arrayContaining(['hardware', 'print-bridge']));
  });
});

describe('ordering', () => {
  it('may read the tables of venue, to print their label', () => {
    const scopes = /^SERVICE_CLIENT_SCOPES=(.+)$/m.exec(readFileSync('env/identity.env.example', 'utf8'))?.[1] ?? '';
    const ordering = scopes.split(',').find((client) => client.startsWith('ordering=')) ?? '';
    expect(ordering.replace('ordering=', '').split(' ')).toContain('venue.tables');
  });
});
