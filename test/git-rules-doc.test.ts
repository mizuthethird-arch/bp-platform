import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const doc = readFileSync('docs/git-rules.md', 'utf8');
const header = readFileSync('.claude/commands/software-task-header.md', 'utf8');

describe('docs/git-rules.md', () => {
  it('says how a repo extends the shared Renovate preset', () => {
    expect(doc).toContain('github>mizuthethird-arch/bp-platform');
  });

  it('says how to apply the rules and that it needs a confirmation', () => {
    expect(doc).toContain('repo-rules.sh');
    expect(doc).toContain('--apply');
  });
});

describe('software-task-header command', () => {
  it('holds the branch and commit rules', () => {
    for (const text of ['feature/Tnnn-slug', 'dev', 'rebase', 'squash', 'bp-service-template']) {
      expect(header).toContain(text);
    }
  });
});
