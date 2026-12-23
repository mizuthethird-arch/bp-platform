import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Service = {
  secrets?: (string | { source: string; target?: string })[];
  depends_on?: Record<string, { condition: string }>;
  healthcheck?: { test: string[] };
};

const { services, secrets } = parse(readFileSync('compose.yaml', 'utf8')) as {
  services: Record<string, Service>;
  secrets: Record<string, { file: string }>;
};
const envOf = (name: string) => readFileSync(`env/${name}.env.example`, 'utf8').split('\n');
const table = parse(readFileSync('gateway/routes.yaml', 'utf8')) as {
  upstreams: Record<string, { url: string; prefix: string }>;
  routes: { prefix: string; upstream: string; auth: string }[];
};
const workflow = readFileSync('.github/workflows/e2e.yml', 'utf8');
const scopes =
  envOf('identity').find((line) => line.startsWith('SERVICE_CLIENT_SCOPES='))?.replace('SERVICE_CLIENT_SCOPES=', '').split(',') ?? [];

describe.each(['intel', 'procurement'])('%s on the platform', (name) => {
  const secret = `service_client_secret_${name}`;

  it('waits for MySQL, RabbitMQ and Valkey, and is healthy only when /readyz answers', () => {
    for (const infra of ['mysql', 'rabbitmq', 'valkey']) {
      expect(services[name]?.depends_on?.[infra]?.condition).toBe('service_healthy');
    }
    expect(services[name]?.healthcheck?.test.join(' ')).toContain('/readyz');
  });

  it('shares its client secret with identity only', () => {
    const holders = Object.entries(services)
      .filter(([, service]) => JSON.stringify(service.secrets ?? []).includes(secret))
      .map(([holder]) => holder);
    expect(holders.sort()).toEqual(['identity', name].sort());
    expect(secrets[secret]?.file).toBe(`./secrets/${secret}.txt`);
    expect(envOf(name)).toContain(`SERVICE_CLIENT_SECRET_FILE=/run/secrets/${secret}`);
  });

  it('answers for the venue of the platform and checks staff sessions with identity', () => {
    for (const line of [
      'VENUE_ID=11111111-1111-1111-1111-111111111111',
      'JWKS_URL=http://identity:3000/.well-known/jwks.json',
      'JWT_ISSUER=https://identity.barpraza.test',
      'CSRF_ALLOWED_ORIGINS=https://bp.localhost',
    ]) {
      expect(envOf(name)).toContain(line);
    }
  });

  it('is served under /api/v1 to signed-in staff only', () => {
    expect(table.upstreams[name]).toEqual({ url: `http://${name}:3000`, prefix: '/api/v1' });
    const routes = table.routes.filter((route) => route.upstream === name);
    expect(routes.length).toBeGreaterThan(0);
    expect(routes.every((route) => route.auth === 'staff')).toBe(true);
  });

  it('is cloned, seeded and started by the e2e workflow', () => {
    expect(workflow).toMatch(new RegExp(`for repo in .*\\bbp-${name}\\b`));
    expect(workflow).toMatch(new RegExp(`for dir in .*\\.\\./bp-${name}\\b`));
    expect(workflow).toMatch(new RegExp(`--wait fiscal .*\\b${name}\\b`));
  });
});

describe('what intel and procurement may do in other services', () => {
  it('gives each one only the scopes it needs', () => {
    expect(scopes).toContain('intel=sales.read events.draft texts.write flags.read recipes.read');
    expect(scopes).toContain('procurement=recipes.read messages.send flags.read');
  });

  it('sends every provider to its mock', () => {
    for (const line of [
      'WEATHER_URL=http://wiremock:8080/weather',
      'FIXTURES_URL=http://wiremock:8080/fixtures',
      'CLAUDE_API_URL=http://wiremock:8080/claude-api',
    ]) {
      expect(envOf('intel')).toContain(line);
    }
    expect(envOf('intel')).toContain('INVENTORY_URL=http://inventory:3000');
    expect(envOf('procurement')).toContain('OCR_URL=http://wiremock:8080/ocr');
  });
});

describe('the invoice files on the upload host', () => {
  it('can be read with a signed link, while every other read stays closed', () => {
    const caddyfile = readFileSync('caddy/Caddyfile', 'utf8');
    expect(caddyfile).toMatch(/@read \{\s+method GET HEAD\s+not path \/bp-invoices\/\*\s+\}\s+respond @read 404/);
    const { identities } = JSON.parse(readFileSync('seaweedfs/s3.json', 'utf8')) as {
      identities: { name: string; actions: string[] }[];
    };
    expect(identities.find(({ name }) => name === 'anonymous')?.actions).toEqual(['Read:bp-media']);
  });
});

describe('the nightly jobs', () => {
  it.each([
    ['0 4', 'intel weather-sync'],
    ['15 4', 'intel forecast'],
    ['0 5', 'procurement cost-refresh'],
  ])('runs at %s: %s', (time, job) => {
    expect(readFileSync('scheduler/crontab', 'utf8').split('\n')).toContain(`${time} * * * node /app/scripts/run-job.ts ${job}`);
  });

  it('is part of the scheduler image and needs a service and a job', () => {
    expect(readFileSync('scheduler/Dockerfile', 'utf8')).toContain('scripts/run-job.ts');
    const run = spawnSync(process.execPath, ['--experimental-strip-types', 'scripts/run-job.ts', 'intel'], { encoding: 'utf8' });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('usage: run-job.ts <service> <job>');
  });
});
