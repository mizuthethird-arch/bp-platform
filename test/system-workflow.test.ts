import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { SERVICES } from '../scripts/gen-secrets.ts';

interface Step {
  uses?: string;
  run?: string;
  if?: string;
}
const { jobs } = parse(readFileSync('.github/workflows/system.yml', 'utf8')) as { jobs: Record<string, { if: string; steps: Step[] }> };
const commands = (job: string) => jobs[job]!.steps.map((step) => step.run ?? step.uses ?? '');

describe('system.yml', () => {
  it.each(Object.keys(jobs))('%s runs by hand and on pull requests with the label system, on a prepared machine', (job) => {
    expect(jobs[job]?.if).toBe("github.event_name != 'pull_request' || contains(github.event.pull_request.labels.*.name, 'system')");
    expect(commands(job)).toContain('./.github/actions/prepare');
  });

  it('starts all the services on an empty machine, seeds them, runs the smoke specs and loads the demo data', () => {
    expect(commands('smoke').filter((command) => command.startsWith('make'))).toEqual(['make up-full', 'make seed', 'make smoke', 'make seed-demo', 'make allergen-sheet', 'make memory']);
  });

  it('loses the data between the backup and the restore, and proves the result with the smoke specs', () => {
    const steps = commands('restore').map((command) => (command.includes('docker volume rm') ? 'lose' : command));
    expect(steps.filter((command) => command.startsWith('make') || command === 'lose')).toEqual([
      'make up-full', 'make seed', 'make smoke', 'make seed-demo', 'make backup', 'lose', 'make restore', 'make up-full', 'make reports-rebuild', 'make smoke',
    ]);
  });

  it('loses the photos and invoice files too, and opens the photos after the restore', () => {
    const steps = commands('restore').join('\n');
    expect(steps).toContain('bp-platform_seaweedfs-data');
    expect(steps).toContain('an invoice photo becomes a draft');
    expect(steps).toContain('https://bp.localhost/media/$key');
  });

  it.each(['alerts', 'chaos'])('runs the %s drill against the whole stack', (drill) => {
    expect(commands(drill)).toContain(`pnpm exec vitest run --config vitest.platform.config.ts ${drill}`);
  });

  it.each(['smoke', 'restore'])('prints the service logs when the %s job fails', (job) => {
    const step = jobs[job]!.steps.find((step) => step.if === 'failure()');
    expect(step?.run).toBe('docker compose --profile core --profile full logs --no-color --tail 200 gateway catalog ordering mysql');
  });

  it('runs the Saturday load and three times that load', () => {
    expect(commands('load').filter((command) => command.startsWith('make load'))).toEqual(['make load', 'make load x=3']);
  });

  it('exports and erases a customer on the same stack', () => {
    expect(commands('smoke')).toContain('pnpm exec vitest run --config vitest.platform.config.ts privacy');
  });

  it('leaves the unit tests to unit.yml', () => {
    expect(jobs).not.toHaveProperty('unit');
  });

  it('runs the contract suite of every provider', () => {
    expect(commands('contracts')).toContain('make contracts');
  });

  it('scans every image, and the running site with the built panel', () => {
    expect(commands('scan')).toContain('make scan');
    expect(commands('zap').filter((command) => command.startsWith('make'))).toEqual(['make up', 'make seed', 'make public-build', 'make zap']);
    expect(readFileSync('.github/workflows/system.yml', 'utf8')).toContain('PANEL_MODE: static');
  });
});

describe('the prepare action', () => {
  const action = readFileSync('.github/actions/prepare/action.yml', 'utf8');

  it.each(SERVICES)('clones %s', (service) => {
    expect(action).toContain(` bp-${service} `);
  });

  it('writes the secrets before it fills Verdaccio, which needs the token of .env', () => {
    expect(action.indexOf('make secrets')).toBeLessThan(action.indexOf('seed-verdaccio.sh'));
  });
});
