import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SERVICES } from '../scripts/gen-secrets.ts';

const doc = readFileSync('docs/multi-venue.md', 'utf8');

describe('docs/multi-venue.md', () => {
  it.each(SERVICES)('says where %s uses the venue', (service) => {
    expect(doc).toMatch(new RegExp(`^\\| ${service} \\||\`${service}\``, 'm'));
  });

  it('compares the two ways, recommends one and says the bar has not decided', () => {
    expect(doc).toContain('A stack per venue');
    expect(doc).toContain('One stack for all venues');
    expect(doc).toContain('**Recommendation:**');
    expect(doc).toContain('that agreement is still open');
  });
});
