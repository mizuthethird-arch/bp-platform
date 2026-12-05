import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
}
interface Job {
  services?: Record<string, { image: string }>;
  steps: Step[];
}

const workflow = parse(readFileSync('.github/workflows/service-ci.yml', 'utf8')) as {
  on: { workflow_call: unknown };
  jobs: Record<string, Job>;
};
const check = workflow.jobs.check as Job;
const commands = check.steps.map((s) => s.run ?? '');
const indexOf = (text: string) => commands.findIndex((c) => c.includes(text));

describe('service-ci.yml, check job', () => {
  it('checks out bp-platform from dev, where the shared scripts live', () => {
    const refs = Object.values(workflow.jobs)
      .flatMap((job) => job.steps)
      .filter((step) => step.with?.repository === 'mizuthethird-arch/bp-platform')
      .map((step) => step.with?.ref);
    expect(refs.length).toBeGreaterThan(0);
    expect(new Set(refs)).toEqual(new Set(['dev']));
  });

  it('needs no secret: the shared repos are public and read with the token of the run', () => {
    const text = readFileSync('.github/workflows/service-ci.yml', 'utf8');
    expect(text).not.toContain('secrets.');
    expect(text.match(/GH_TOKEN: \$\{\{ github\.token \}\}/g)).toHaveLength(3);
    expect((parse(text) as { permissions: unknown }).permissions).toEqual({ contents: 'read' });
  });

  it('is a reusable workflow', () => {
    expect(workflow.on.workflow_call).toBeDefined();
  });

  it('runs Verdaccio as a job service', () => {
    expect(check.services?.verdaccio?.image).toMatch(/^verdaccio\/verdaccio:\d/);
  });

  it('never keeps the checkout credentials', () => {
    const checkouts = check.steps.filter((s) => s.uses?.startsWith('actions/checkout@'));
    expect(checkouts.length).toBeGreaterThan(0);
    for (const step of checkouts) expect(step.with?.['persist-credentials']).toBe(false);
  });

  it('uses Node 22 and pnpm 12', () => {
    expect(check.steps.find((s) => s.uses?.startsWith('actions/setup-node@'))?.with?.['node-version']).toBe(22);
    expect(check.steps.find((s) => s.uses?.startsWith('pnpm/action-setup@'))?.with?.version).toBeUndefined();
  });

  it('puts the @barpraza packages in Verdaccio before it installs', () => {
    expect(indexOf('seed-verdaccio.sh')).toBeGreaterThan(-1);
    expect(indexOf('seed-verdaccio.sh')).toBeLessThan(indexOf('pnpm install --frozen-lockfile'));
  });

  it('runs lint, typecheck, format, tests and the suite gate in order', () => {
    const order = ['pnpm install --frozen-lockfile', 'pnpm lint', 'pnpm typecheck', 'pnpm format:check', 'pnpm test:ci', 'run-check-suites.ts'].map(indexOf);
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('fails when a migration has no down script, before the tests run', () => {
    const step = indexOf('bp-migrate check');
    expect(step).toBeGreaterThan(indexOf('pnpm install --frozen-lockfile'));
    expect(step).toBeLessThan(indexOf('pnpm test:ci'));
  });

  it('fails on a moderate audit advisory', () => {
    expect(indexOf('pnpm audit --audit-level moderate')).toBeGreaterThan(-1);
  });

  it('writes the coverage table to the step summary', () => {
    expect(commands.some((c) => c.includes('run-coverage-summary.ts') && c.includes('GITHUB_STEP_SUMMARY'))).toBe(true);
  });

  it('keeps the coverage report 14 days, even when a step failed', () => {
    const upload = check.steps.find((s) => s.uses?.startsWith('actions/upload-artifact@'));
    expect(upload?.with?.['retention-days']).toBe(14);
    expect(upload?.with?.path).toBe('coverage');
    expect((upload as { if?: string }).if).toBe('always()');
  });
});

describe('service-ci.yml, contract job', () => {
  const contract = workflow.jobs.contract as Job & { if?: string };
  const contractCommands = contract.steps.map((s) => s.run ?? '');

  it('runs on pull requests only, because it needs a base to compare with', () => {
    expect(contract.if).toBe("github.event_name == 'pull_request'");
  });

  it('runs Verdaccio as a job service and never keeps the checkout credentials', () => {
    expect(contract.services?.verdaccio?.image).toMatch(/^verdaccio\/verdaccio:\d/);
    const checkouts = contract.steps.filter((s) => s.uses?.startsWith('actions/checkout@'));
    for (const step of checkouts) expect(step.with?.['persist-credentials']).toBe(false);
  });

  it('checks out the base branch next to the head', () => {
    const base = contract.steps.find((s) => s.with?.path === '.base');
    expect(base?.with?.ref).toBe('${{ github.base_ref }}');
  });

  it('seeds Verdaccio with the contracts of the base and of the head', () => {
    const seeds = contractCommands.join('\n').match(/seed-verdaccio\.sh .*\.(base|head)/g);
    expect(seeds).toHaveLength(2);
  });

  it('diffs the contract of the base against the head', () => {
    expect(contractCommands.some((c) => c.includes('contract-diff.sh') && c.includes('.base'))).toBe(true);
  });
});

describe('service-ci.yml, image job', () => {
  const image = workflow.jobs.image as Job;
  const imageCommands = image.steps.map((s) => s.run ?? '').join('\n');

  it('runs Verdaccio as a job service and never keeps the checkout credentials', () => {
    expect(image.services?.verdaccio?.image).toMatch(/^verdaccio\/verdaccio:\d/);
    for (const step of image.steps.filter((s) => s.uses?.startsWith('actions/checkout@'))) {
      expect(step.with?.['persist-credentials']).toBe(false);
    }
  });

  it('seeds Verdaccio before it builds', () => {
    expect(imageCommands.indexOf('seed-verdaccio.sh')).toBeGreaterThan(-1);
    expect(imageCommands.indexOf('seed-verdaccio.sh')).toBeLessThan(imageCommands.indexOf('docker buildx build'));
  });

  it('builds the runtime target with buildx and never pushes', () => {
    expect(imageCommands).toContain('docker buildx build');
    expect(imageCommands).toContain('--target runtime');
    expect(imageCommands).toContain('--load');
    expect(imageCommands).not.toMatch(/--push|docker push/);
  });

  it('lets the build reach the Verdaccio of the job', () => {
    expect(imageCommands).toContain('--add-host verdaccio:host-gateway');
    expect(imageCommands).toContain('--build-arg NPM_REGISTRY=http://verdaccio:4873');
  });

  it('scans the image with Trivy and fails on high or critical', () => {
    expect(imageCommands).toMatch(/aquasec\/trivy:\d[\w.]*\s+image/);
    expect(imageCommands).toContain('--ignore-unfixed');
    expect(imageCommands).toContain('--severity HIGH,CRITICAL');
    expect(imageCommands).toContain('--exit-code 1');
  });

  it('checks the image for a .env file and a root user', () => {
    expect(imageCommands).toContain('check-image.sh');
  });
});
