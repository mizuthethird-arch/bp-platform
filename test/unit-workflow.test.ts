import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

interface Step {
  run?: string;
  if?: string;
  'continue-on-error'?: unknown;
}
interface Job {
  if?: string;
  'runs-on': string;
  'timeout-minutes'?: number;
  'continue-on-error'?: unknown;
  strategy: { 'fail-fast': boolean; matrix: Record<string, unknown> };
  defaults: { run: { shell: string } };
  steps: Step[];
}
const workflow = parse(readFileSync('.github/workflows/unit.yml', 'utf8')) as {
  on: Record<string, unknown>;
  permissions: Record<string, string>;
  jobs: Record<string, Job>;
};
const job = workflow.jobs.unit!;
const commands = job.steps.map((step) => step.run?.trim() ?? '');
const script = commands.join('\n');

describe('unit.yml', () => {
  it('starts on every pull request, on a push to dev and by hand', () => {
    expect(workflow.on).toEqual({ pull_request: null, push: { branches: ['dev'] }, workflow_dispatch: null });
    expect(job.if).toBeUndefined();
  });

  it('only reads the repo', () => {
    expect(workflow.permissions).toEqual({ contents: 'read' });
    expect(job).not.toHaveProperty('permissions');
  });

  it('runs one job on Linux and Windows, and one failure does not stop the other', () => {
    expect(Object.keys(workflow.jobs)).toEqual(['unit']);
    expect(job.strategy).toEqual({ 'fail-fast': false, matrix: { os: ['ubuntu-24.04', 'windows-2025'] } });
    expect(job['runs-on']).toBe('${{ matrix.os }}');
  });

  it('uses bash on both machines and has a time limit', () => {
    expect(job.defaults.run.shell).toBe('bash');
    expect(job['timeout-minutes']).toBeGreaterThan(0);
  });

  it.each(['pnpm typecheck', 'pnpm coverage'])('runs %s on both machines, after the install', (command) => {
    const step = job.steps.find((step) => step.run?.trim() === command);
    expect(step).toBeDefined();
    expect(step).not.toHaveProperty('if');
    expect(commands.indexOf(command)).toBeGreaterThan(commands.findIndex((run) => run.includes('install --frozen-lockfile')));
  });

  it('runs no test step on only one machine', () => {
    const testSteps = job.steps.filter((step) => /pnpm (typecheck|coverage|test|exec vitest)/.test(step.run ?? ''));
    expect(testSteps.filter((step) => step.if !== undefined)).toEqual([]);
  });

  it('never ignores a failure', () => {
    expect(job).not.toHaveProperty('continue-on-error');
    expect(job.steps.filter((step) => 'continue-on-error' in step)).toEqual([]);
  });

  it('installs the repo and the three simulators with their lockfiles', () => {
    expect(script).toMatch(/^\s*pnpm install --frozen-lockfile$/m);
    expect(script).toMatch(/for mock in payments-sim push-sink printer-sim; do .*pnpm --dir "mocks\/\$mock" install --frozen-lockfile/);
  });

  it('fills the registry before the first install', () => {
    const seed = script.indexOf('scripts/ci/seed-verdaccio.sh');
    expect(seed).toBeGreaterThan(-1);
    expect(seed).toBeLessThan(script.indexOf('install --frozen-lockfile'));
  });
});
