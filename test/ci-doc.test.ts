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
    expect(doc).toContain('BP_READ_TOKEN');
    expect(doc).toContain('seed-verdaccio.sh');
    expect(doc).toContain('release of that tag');
  });

  it('says how to run the nightly e2e and label a pull request', () => {
    expect(doc).toContain('e2e');
    expect(doc).toContain('label');
  });
});
