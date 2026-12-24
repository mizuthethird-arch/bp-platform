import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

let repos = '';

beforeEach(() => {
  repos = mkdtempSync(join(tmpdir(), 'bp-repos-'));
  for (const name of ['bp-gateway', 'bp-ops', 'bp-fiscal']) mkdirSync(join(repos, name));
});

afterEach(() => rmSync(repos, { recursive: true, force: true }));

function platform(...args: string[]) {
  const result = spawnSync('bash', ['scripts/platform.sh', ...args], {
    encoding: 'utf8',
    env: { ...process.env, PLATFORM_DRY_RUN: '1', BP_REPOS_DIR: repos },
  });
  return { status: result.status, out: result.stdout, err: result.stderr };
}

const dockerLines = (out: string) => out.split('\n').filter((line) => line.startsWith('docker compose'));

describe('scripts/platform.sh', () => {
  it('up starts the infra and only the core services whose repo exists', () => {
    const { status, out, err } = platform('up');
    expect(status).toBe(0);
    const [line] = dockerLines(out);
    expect(line).toContain('--profile core up -d --build --wait');
    for (const name of ['caddy', 'mysql', 'rabbitmq', 'valkey', 'clickhouse', 'seaweedfs', 'lgtm', 'verdaccio', 'gateway', 'ops']) {
      expect(line.split(' ')).toContain(name);
    }
    expect(line.split(' ')).not.toContain('identity');
    expect(line.split(' ')).not.toContain('fiscal');
    expect(line.split(' ')).not.toContain('stripe-mock');
    expect(err).toContain('skipping identity');
  });

  it('up creates the buckets with the one-shot seaweedfs-init after the wait, so --wait does not see a container that exits', () => {
    const lines = dockerLines(platform('up').out);
    expect(lines[0].split(' ')).not.toContain('seaweedfs-init');
    expect(lines[1]).toBe('docker compose --profile core up seaweedfs-init');
    expect(dockerLines(platform('up-full').out)[1]).toBe('docker compose --profile core --profile full up seaweedfs-init');
  });

  it('up refreshes the env files first and rebuilds the images, so a pull cannot leave the stack stale', () => {
    const { out } = platform('up');
    expect(out.startsWith('bash scripts/secrets.sh')).toBe(true);
    expect(dockerLines(out)[0]).toContain('up -d --build --wait');
  });

  it('up does not fail when no service repo exists', () => {
    rmSync(join(repos, 'bp-gateway'), { recursive: true });
    rmSync(join(repos, 'bp-ops'), { recursive: true });
    const { status, out } = platform('up');
    expect(status).toBe(0);
    expect(dockerLines(out)[0]).toContain('mysql');
  });

  it('up-full adds the full services that exist', () => {
    const { out } = platform('up-full');
    const line = dockerLines(out)[0];
    expect(line).toContain('--profile core --profile full up -d --build --wait');
    expect(line.split(' ')).toContain('fiscal');
    expect(line.split(' ')).toContain('gateway');
    expect(line.split(' ')).toContain('stripe-mock');
    expect(line.split(' ')).toContain('print-bridge');
  });

  it('down and reset take both profiles, and reset wipes volumes', () => {
    expect(dockerLines(platform('down').out)[0]).toBe('docker compose --profile core --profile full down');
    expect(dockerLines(platform('reset').out)[0]).toBe('docker compose --profile core --profile full down -v --remove-orphans');
  });

  it('ps and logs call docker compose', () => {
    expect(dockerLines(platform('ps').out)[0]).toBe('docker compose --profile core --profile full ps');
    expect(dockerLines(platform('logs', 'ops').out)[0]).toBe('docker compose --profile core --profile full logs -f --tail 100 ops');
  });

  it('reports-rebuild refills the reports read model in a one-off reports container', () => {
    const { out } = platform('reports-rebuild');
    expect(dockerLines(out)[0]).toBe('docker compose --profile core --profile full run --rm reports pnpm rebuild:dev');
  });

  it('logs and migrate need a service name', () => {
    expect(platform('logs').status).toBe(1);
    expect(platform('migrate').status).toBe(1);
  });

  it('migrate runs the service migrate job as its migrator user', () => {
    const { out } = platform('migrate', 'ordering');
    expect(dockerLines(out)[0]).toBe(
      'docker compose --profile core --profile full run --rm -e DB_USER=ordering_migrator -e DB_PASSWORD_FILE=/run/secrets/db_migrator_password ordering pnpm migrate up',
    );
  });

  it('rejects a service that does not exist and services without a database', () => {
    expect(platform('migrate', 'nope').status).toBe(1);
    expect(platform('logs', 'nope').status).toBe(1);
    expect(platform('migrate', 'gateway').status).toBe(1);
  });

  it('seeds the legacy reference data through the legacy container', () => {
    const { status, out } = platform('seed');
    expect(status).toBe(0);
    expect(out).toContain('docker compose exec -T legacy sh /opt/with-secrets.sh pnpm exec tsx scripts/seed-reference.ts');
  });

  it('seeds each existing service, rebuilt so a new seed script is picked up, in dependency order after the legacy seed', () => {
    const lines = dockerLines(platform('seed').out);
    expect(lines).toEqual([
      'docker compose exec -T legacy sh /opt/with-secrets.sh pnpm exec tsx scripts/seed-reference.ts',
      'docker compose --profile core --profile full run --rm --build ops pnpm seed',
      'docker compose --profile core --profile full run --rm --build fiscal pnpm seed',
    ]);
  });

  const menu = (task: string) =>
    `docker compose --profile core --profile e2e run --rm --no-deps -e STAFF_EMAIL -e STAFF_PASSWORD e2e sh -c pnpm install --frozen-lockfile --silent && node scripts/run-menu.ts ${task}`;

  it('seed loads the menu of the bar after the services, only when the file is there', () => {
    const file = join(repos, 'menu.csv');
    expect(platform('seed').out).not.toContain('run-menu');
    writeFileSync(file, '');
    process.env.REAL_MENU = file;
    const { status, out } = platform('seed');
    delete process.env.REAL_MENU;
    expect(status).toBe(0);
    expect(dockerLines(out).at(-1)).toBe(menu('real'));
  });

  it('seed-demo loads the demo data and then refills the reports with its orders', () => {
    expect(dockerLines(platform('seed-demo').out)).toEqual([menu('demo'), 'docker compose --profile core --profile full run --rm reports pnpm rebuild:dev']);
  });

  it('handover writes the handover document again', () => {
    expect(platform('handover').out).toContain('node scripts/run-handover.ts');
  });

  it('allergen-sheet prints the sheet from the running stack', () => {
    expect(dockerLines(platform('allergen-sheet').out)).toEqual([menu('sheet')]);
  });

  it('runs the e2e container with the e2e and core profiles, because it waits for ops', () => {
    const { status, out } = platform('e2e');
    expect(status).toBe(0);
    expect(dockerLines(out)).toEqual(['docker compose --profile core --profile e2e run --rm --build e2e sh e2e/run.sh --project=core']);
  });

  it('e2e-full runs every spec with both profiles, as often as asked, and then lists the routes used', () => {
    const run = 'docker compose --profile core --profile full --profile e2e run --rm --build e2e sh e2e/run.sh';
    const routes = 'docker compose --profile core --profile full --profile e2e run --rm --no-deps e2e node scripts/run-route-coverage.ts';
    expect(dockerLines(platform('e2e-full').out)).toEqual([`${run} --repeat-each=1`, routes]);
    expect(dockerLines(platform('e2e-full', '3').out)).toEqual([`${run} --repeat-each=3`, routes]);
  });

  it('keeps the service logs in e2e/artifacts and fails when the suite fails', () => {
    const bin = mkdtempSync(join(tmpdir(), 'bp-bin-'));
    const stub = join(bin, 'docker');
    writeFileSync(stub, ['#!/bin/sh', 'case "$*" in *" run "*) exit 1 ;; *) echo "log line" ;; esac', ''].join(String.fromCharCode(10)));
    chmodSync(stub, 0o755);
    const result = spawnSync('bash', ['scripts/platform.sh', 'e2e'], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` },
    });
    expect(result.status).toBe(1);
    expect(readFileSync('e2e/artifacts/service-logs.log', 'utf8')).toContain('log line');
    rmSync(bin, { recursive: true, force: true });
    rmSync('e2e/artifacts', { recursive: true, force: true });
  });

  it('smoke runs only the smoke specs, with both profiles up', () => {
    expect(dockerLines(platform('smoke').out)).toEqual(['docker compose --profile core --profile full --profile e2e run --rm --build e2e sh e2e/run.sh smoke/']);
  });

  it('backup and restore run their scripts, and restore takes the folder of a backup', () => {
    expect(platform('backup').out.trim()).toBe('bash scripts/backup.sh');
    expect(platform('restore').out.trim()).toBe('bash scripts/restore.sh');
    expect(platform('restore', '20260101T000000Z').out.trim()).toBe('bash scripts/restore.sh 20260101T000000Z');
  });

  it('load runs k6 once, or as many times over the Saturday load as asked', () => {
    expect(platform('load').out.trim()).toBe('env LOAD=1 docker compose --profile load run --rm k6');
    expect(platform('load', '3').out.trim()).toBe('env LOAD=3 docker compose --profile load run --rm k6');
  });

  it('memory and contracts run their scripts', () => {
    expect(platform('memory').out.trim()).toBe('node scripts/run-memory.ts');
    expect(platform('contracts').out.trim()).toBe('node scripts/run-contract-suites.ts');
  });

  it('does not seed services without a database or without a repo', () => {
    const joined = dockerLines(platform('seed').out).join(' ');
    expect(joined).not.toContain('gateway pnpm seed');
    expect(joined).not.toContain('identity pnpm seed');
  });

  it('rejects an unknown target with the list of targets', () => {
    const { status, err } = platform('nope');
    expect(status).toBe(1);
    expect(err).toContain('usage:');
  });
});

describe('Makefile', () => {
  const makefile = readFileSync('Makefile', 'utf8');

  it.each(['up', 'up-full', 'down', 'reset', 'seed', 'e2e', 'e2e-full', 'smoke', 'memory', 'contracts', 'secrets', 'logs', 'ps', 'migrate', 'test-platform'])(
    'has the %s target calling the platform script',
    (target) => {
      expect(makefile).toMatch(new RegExp(`^${target}:`, 'm'));
    },
  );

  it('passes s=<svc> to logs and migrate', () => {
    expect(makefile).toContain('bash scripts/platform.sh logs $(s)');
    expect(makefile).toContain('bash scripts/platform.sh migrate $(s)');
  });
});

describe('scripts/platform.sh simulate-aggregator', () => {
  it('sends an order of the platform, with the store and key of the walkthrough unless others are given', () => {
    const run = 'node scripts/run-simulate.ts';
    expect(platform('simulate-aggregator', 'glovo').out).toContain(`${run} glovo praza-1 dev-integration-key`);
    expect(platform('simulate-aggregator', 'uber_eats', 'store-2', 'key-2').out).toContain(`${run} uber_eats store-2 key-2`);
  });

  it('loads the core services that e2e depends on', () => {
    expect(platform('simulate-aggregator', 'glovo').out).toContain('docker compose --profile core --profile e2e run --rm --no-deps e2e');
  });

  it('needs a platform', () => {
    expect(platform('simulate-aggregator').status).toBe(1);
  });

  it('has a target in the Makefile', () => {
    expect(readFileSync('Makefile', 'utf8')).toContain('bash scripts/platform.sh simulate-aggregator $(p) $(s) $(k)');
  });
});

describe('scripts/platform.sh hook', () => {
  it('runs the hook simulator with the provider and event', () => {
    const { out } = platform('hook', 'aggregators', 'uber-eats-order');
    expect(out).toContain('node scripts/run-hook.ts aggregators uber-eats-order');
  });

  it('needs a provider and an event', () => {
    expect(platform('hook').status).toBe(1);
    expect(platform('hook', 'aggregators').status).toBe(1);
  });

  it('starts the mock providers with the infra', () => {
    const line = dockerLines(platform('up').out)[0];
    for (const name of ['mailpit', 'oauth', 'wiremock', 'payments-sim']) expect(line.split(' ')).toContain(name);
  });

  it('has a hook target in the Makefile', () => {
    expect(readFileSync('Makefile', 'utf8')).toContain('bash scripts/platform.sh hook $(p) $(e)');
  });
});
