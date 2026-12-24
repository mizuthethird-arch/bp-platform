import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

interface Step {
  uses?: string;
  run?: string;
  if?: string;
  with?: Record<string, unknown>;
}
const workflow = parse(readFileSync('.github/workflows/e2e.yml', 'utf8')) as {
  on: { pull_request: { types: string[] }; workflow_dispatch: { inputs: { times: { default: string } } } };
  jobs: { e2e: { if: string; strategy: unknown; 'runs-on': string; env: Record<string, string>; steps: Step[] }; core: { if: string; env: Record<string, string>; steps: Step[] } };
};
const { e2e, core } = workflow.jobs;
const commands = e2e.steps.map((s) => s.run ?? '');

describe('e2e.yml', () => {
  it('starts every night on dev, with the suite 3 times', () => {
    const nightly = parse(readFileSync('.github/workflows/nightly.yml', 'utf8')) as { on: { schedule: { cron: string }[] }; jobs: { start: { steps: Step[] } } };
    expect(nightly.on.schedule).toEqual([{ cron: '30 2 * * *' }]);
    expect(nightly.jobs.start.steps.map((step) => step.run)).toEqual(['gh workflow run e2e.yml --ref dev -f times=3', 'gh workflow run system.yml --ref dev']);
  });

  it('runs on pull requests, also when a label is added, and by hand', () => {
    expect(workflow.on.pull_request.types).toEqual(['opened', 'synchronize', 'reopened', 'labeled']);
    expect(workflow.on.workflow_dispatch).toBeDefined();
  });

  it('on a pull request runs only when it has the e2e label', () => {
    expect(e2e.if).toBe("github.event_name != 'pull_request' || contains(github.event.pull_request.labels.*.name, 'e2e')");
  });

  it('never keeps the checkout credentials', () => {
    for (const step of e2e.steps.filter((s) => s.uses?.startsWith('actions/checkout@'))) {
      expect(step.with?.['persist-credentials']).toBe(false);
    }
  });

  it('starts the platform and runs the e2e suite, in that order', () => {
    const up = commands.findIndex((c) => c.trim() === 'make up-full');
    const run = commands.findIndex((c) => c.startsWith('make e2e-full'));
    expect(up).toBeGreaterThan(-1);
    expect(run).toBeGreaterThan(up);
  });

  it('prints the load of the machine before it measures the public site', () => {
    const load = commands.findIndex((c) => c.includes('docker stats --no-stream'));
    expect(load).toBeGreaterThan(-1);
    expect(commands.findIndex((c) => c.includes('scripts/lighthouse.sh'))).toBe(load + 1);
  });

  it('clones every repo the core platform builds from, at dev, next to this checkout', () => {
    const clone = commands.find((c) => c.includes('git clone')) ?? '';
    for (const repo of ['bp-gateway', 'bp-identity', 'bp-venue', 'bp-realtime', 'bp-catalog', 'bp-ordering', 'bp-ops', 'bp-content', 'bp-reports', 'dasboard-backend-bar-praza-project', 'dashboard-frontend-bar-praza-project']) {
      expect(clone).toContain(repo);
    }
    expect(clone).toContain('branch=dev');
    expect(clone).toContain('--branch "$branch"');
    expect(clone).toContain('"../$repo"');
  });

  it('can start as another venue, by hand, and then runs only the smoke specs', () => {
    const named = (name: string) => e2e.steps.find((step) => (step as { name?: string }).name === name);
    expect(named('Start as another venue')).toMatchObject({ if: 'inputs.venue_id', env: { OTHER_VENUE: '${{ inputs.venue_id }}' } });
    expect(named('Smoke specs of the other venue')?.if).toBe('inputs.venue_id');
    expect(e2e.steps.find((step) => step.run?.startsWith('make e2e-full'))?.if).toBe('${{ !inputs.venue_id }}');
    expect(commands.findIndex((c) => c.includes('OTHER_VENUE'))).toBeLessThan(commands.findIndex((c) => c.trim() === 'make up-full'));
  });

  it('generates the secrets and fills Verdaccio before the platform starts', () => {
    const up = commands.findIndex((c) => c.trim() === 'make up-full');
    const secrets = commands.findIndex((c) => c.includes('make secrets'));
    const seedVerdaccio = commands.findIndex((c) => c.includes('scripts/ci/seed-verdaccio.sh'));
    expect(secrets).toBeGreaterThan(-1);
    expect(seedVerdaccio).toBeGreaterThan(secrets);
    expect(up).toBeGreaterThan(seedVerdaccio);
  });

  it('fills Verdaccio for the mocks and for every service', () => {
    const seedVerdaccio = commands.find((c) => c.includes('scripts/ci/seed-verdaccio.sh')) ?? '';
    for (const name of ['payments-sim', 'push-sink', 'printer-sim', 'gateway', 'identity', 'venue', 'realtime', 'catalog', 'ordering', 'ops', 'content', 'reports']) {
      expect(seedVerdaccio).toContain(name);
    }
  });

  it('runs on the runner image whose Compose still honours COMPOSE_BAKE=false', () => {
    expect(e2e['runs-on']).toBe('ubuntu-24.04');
  });

  it('fills Verdaccio for the e2e runner, which installs from the lockfile of this repo', () => {
    const seedVerdaccio = commands.find((c) => c.includes('scripts/ci/seed-verdaccio.sh')) ?? '';
    expect(seedVerdaccio).toMatch(/for dir in \. /);
  });

  it('builds the images against the Verdaccio of the runner', () => {
    for (const job of [e2e, core]) expect(job.env).toEqual({ NPM_REGISTRY: 'http://127.0.0.1:4873', BUILD_NETWORK: 'host', COMPOSE_BAKE: 'false' });
  });

  it('seeds the platform after it starts and before the suite runs', () => {
    const up = commands.findIndex((c) => c.trim() === 'make up-full');
    const seed = commands.findIndex((c) => c.trim() === 'make seed');
    const run = commands.findIndex((c) => c.startsWith('make e2e-full'));
    expect(seed).toBeGreaterThan(up);
    expect(run).toBeGreaterThan(seed);
  });

  it('runs the suite once, or 3 times on 3 machines when asked, and never hides a failure with a retry', () => {
    expect(commands).toContain('make e2e-full');
    expect(e2e.strategy).toEqual({ 'fail-fast': false, matrix: { run: "${{ fromJSON(inputs.times == '3' && '[1, 2, 3]' || '[1]') }}" } });
    expect(workflow.on.workflow_dispatch.inputs.times.default).toBe('1');
    expect(readFileSync('e2e/playwright.config.ts', 'utf8')).toContain('retries: 0');
  });

  it('runs the core specs with only the core services, except on pull requests', () => {
    expect(core.if).toBe("github.event_name != 'pull_request' && !inputs.venue_id");
    expect(core.steps.map((step) => step.run).filter((run) => run?.startsWith('make'))).toEqual(['make up', 'make seed', 'make public-build', 'make e2e']);
  });

  it('stops RabbitMQ under the catalog after the suite', () => {
    const run = commands.findIndex((c) => c.startsWith('make e2e-full'));
    const outage = commands.findIndex((c) => c.includes('vitest.platform.config.ts catalog-outage'));
    expect(outage).toBeGreaterThan(run);
    expect(commands[outage]).toContain('pnpm install --frozen-lockfile');
  });

  it('keeps the e2e artifacts, even when the suite failed', () => {
    const upload = e2e.steps.find((s) => s.uses?.startsWith('actions/upload-artifact@'));
    expect(upload?.if).toBe('always()');
    expect(upload?.with?.path).toBe('e2e/artifacts');
    expect(upload?.with?.['retention-days']).toBe(14);
  });

  it('always stops the platform at the end', () => {
    const last = e2e.steps[e2e.steps.length - 1];
    expect(last?.if).toBe('always()');
    expect(last?.run).toBe('make reset');
  });
});
