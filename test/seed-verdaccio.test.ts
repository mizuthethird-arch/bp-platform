import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const script = readFileSync('scripts/ci/seed-verdaccio.sh', 'utf8');

describe('seed-verdaccio.sh', () => {
  it('clones bp-shared in full, because a partial clone fetches later without the token', () => {
    expect(script).toContain('clone --quiet https://github.com/mizuthethird-arch/bp-shared.git');
    expect(script).not.toContain('--filter=blob');
  });
});
