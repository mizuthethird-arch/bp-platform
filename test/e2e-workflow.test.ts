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
  on: { pull_request: { types: string[] }; workflow_dispatch: unknown };
  jobs: { e2e: { if: string; steps: Step[] } };
};
const { e2e } = workflow.jobs;
const commands = e2e.steps.map((s) => s.run ?? '');

describe('e2e.yml', () => {
  it('runs every night', () => {
    const nightly = parse(readFileSync('.github/workflows/nightly.yml', 'utf8'));
    expect(nightly.on.schedule).toEqual([{ cron: '30 2 * * *' }]);
    expect(nightly.jobs.start.steps.map((step: { run: string }) => step.run)).toEqual([
      'gh workflow run e2e.yml --ref dev -f times=3',
      'gh workflow run system.yml --ref dev',
    ]);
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
    const up = commands.findIndex((c) => c.trim() === 'make up');
    const run = commands.findIndex((c) => c.trim() === 'make e2e');
    expect(up).toBeGreaterThan(-1);
    expect(run).toBeGreaterThan(up);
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
