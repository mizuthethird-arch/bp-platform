import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Service = {
  secrets?: (string | { source: string; target?: string })[];
  depends_on?: Record<string, { condition: string }>;
  healthcheck?: { test: string[] };
};
type Step = { run?: string; env?: Record<string, string> };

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

  it('opens only the read of a QR to anyone and keeps its creation for staff', () => {
    expect(table.routes.filter((route) => route.upstream === 'booking')).toEqual([
      { prefix: '/tables/*/qr', upstream: 'booking', auth: 'staff', exact: true, methods: ['POST'] },
      { prefix: '/qr/*', upstream: 'booking', auth: 'pub', exact: true, methods: ['GET'] },
    ]);
  });

  it('sends the orders of a QR to ordering', () => {
    expect(table.routes.filter((route) => route.prefix.startsWith('/qr/') && route.upstream !== 'booking')).toEqual([
      { prefix: '/qr/*/orders', upstream: 'ordering', auth: 'pub', exact: true, methods: ['POST'] },
    ]);
  });

  it('never routes an internal path', () => {
    expect(table.routes.filter((route) => route.prefix.startsWith('/internal'))).toEqual([]);
  });
});

/** Runs the clone step with a git that only writes down its arguments and GIT_ variables. */
function runClone(token: string): { calls: string[]; output: string } {
  const root = mkdtempSync(join(tmpdir(), 'bp-clone-'));
  try {
    mkdirSync(join(root, 'bin'));
    mkdirSync(join(root, 'work'));
    writeFileSync(join(root, 'bin/git'), '#!/bin/sh\necho "$* $(env | grep ^GIT_ | tr \'\\n\' \' \')" >> ../calls\n', {
      mode: 0o755,
    });
    const script = steps.find((step) => step.run?.includes('git clone'))?.run ?? '';
    const result = spawnSync('bash', ['-c', `export PATH="$(cd ../bin && pwd):$PATH"\n${script}`], {
      cwd: join(root, 'work'),
      encoding: 'utf8',
      env: { ...process.env, BP_READ_TOKEN: token },
    });
    expect(result.status, result.stderr).toBe(0);
    return {
      calls: readFileSync(join(root, 'calls'), 'utf8').trim().split('\n'),
      output: result.stdout + result.stderr,
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('booking in the e2e workflow', () => {
  it('gives BP_READ_TOKEN to the clone step only', () => {
    const holders = steps.filter((step) => JSON.stringify(step).includes('secrets.BP_READ_TOKEN'));
    expect(holders).toHaveLength(1);
    expect(holders[0]?.run).toContain('git clone');
    expect(Object.values(holders[0]?.env ?? {})).toContain('${{ secrets.BP_READ_TOKEN }}');
    expect(workflow.split('secrets.BP_READ_TOKEN')).toHaveLength(2);
  });

  it('clones only bp-booking with the token, the others anonymously, and never prints it', () => {
    const first = runClone('token-one');
    const second = runClone('token-two');
    expect(first.calls.filter((call) => call.includes('bp-booking'))).toHaveLength(1);
    const withToken = first.calls.filter((call, index) => call !== second.calls[index]);
    expect(withToken).toHaveLength(1);
    expect(withToken[0]).toContain('bp-booking');
    expect(first.output).toBe(second.output);
    expect(first.output).not.toContain('token-one');
  }, 60_000);
});
