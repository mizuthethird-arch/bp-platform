import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function serviceDir(withPackage: boolean): string {
  const dir = mkdtempSync(join(tmpdir(), 'contract-'));
  if (withPackage) {
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: '@barpraza/bp-x', dependencies: { '@barpraza/contracts': '0.5.0' } }));
    writeFileSync(join(dir, 'openapi.link'), 'node_modules/@barpraza/contracts/openapi/x.yaml\n');
  }
  return dir;
}

describe('scripts/ci/contract-diff.sh', () => {
  it('has nothing to compare when the base branch of a new repo has no package.json yet', () => {
    const result = spawnSync('sh', ['scripts/ci/contract-diff.sh', serviceDir(false), serviceDir(true)], { encoding: 'utf8' });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('nothing to compare');
  });

  it('has nothing to compare when both sides pin the same contracts version', () => {
    const result = spawnSync('sh', ['scripts/ci/contract-diff.sh', serviceDir(true), serviceDir(true)], { encoding: 'utf8' });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Contracts stay at 0.5.0');
  });
});
