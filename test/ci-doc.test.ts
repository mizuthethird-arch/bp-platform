import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const doc = readFileSync('docs/ci.md', 'utf8');

describe('docs/ci.md', () => {
  it('shows the workflow a service repo calls', () => {
    expect(doc).toContain('uses: mizuthethird-arch/bp-platform/.github/workflows/service-ci.yml@dev');
    expect(doc).toContain('secrets: inherit');
  });

  it('says what the gate checks', () => {
    for (const word of ['lint', 'typecheck', 'format:check', 'test:ci', '98%', 'Trivy', 'audit', 'oasdiff']) {
      expect(doc).toContain(word);
    }
  });

  it('explains how hosted runners get the @barpraza packages', () => {
    expect(doc).toContain('No secret is needed');
    expect(doc).not.toContain('BP_READ_TOKEN');
    expect(doc).toContain('seed-verdaccio.sh');
    expect(doc).toContain('release of that tag');
  });

  it('says how to run the nightly e2e and label a pull request', () => {
    expect(doc).toContain('e2e');
    expect(doc).toContain('label');
  });

  it('says that the unit tests run on Linux and Windows', () => {
    expect(doc).toMatch(/unit\.yml.*Windows/);
  });

  it('explains how to run the workflows locally', () => {
    expect(doc).toContain('make ci-local REPO=');
    expect(doc).toContain('act');
    expect(doc).toContain('ubuntu-24.04');
    expect(doc).toContain('8 GB');
  });
});
