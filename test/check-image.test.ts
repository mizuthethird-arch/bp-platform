import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const script = readFileSync('scripts/ci/check-image.sh', 'utf8');

describe('check-image.sh', () => {
  it('does not stop on find errors, since a non-root user cannot read every folder', () => {
    expect(script).toContain("2>/dev/null || true");
  });
});
