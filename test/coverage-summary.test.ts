import { describe, expect, it } from 'vitest';
import { renderCoverageTable } from '../scripts/coverage-summary.ts';

const metric = (covered: number, total: number) => ({ total, covered, skipped: 0, pct: total === 0 ? 100 : (covered / total) * 100 });

const summary = {
  total: {
    lines: metric(99, 100),
    statements: metric(99, 100),
    functions: metric(49, 50),
    branches: metric(97, 100),
  },
};

describe('renderCoverageTable', () => {
  it('writes a markdown table with one row per metric', () => {
    const table = renderCoverageTable(summary);
    expect(table).toContain('| Metric | Covered | Total | % | Gate |');
    expect(table).toContain('| Lines | 99 | 100 | 99.00 | pass |');
    expect(table).toContain('| Functions | 49 | 50 | 98.00 | pass |');
  });

  it('marks a metric under the minimum as FAIL', () => {
    expect(renderCoverageTable(summary)).toContain('| Branches | 97 | 100 | 97.00 | FAIL |');
  });

  it('uses the minimum given, 98 by default', () => {
    expect(renderCoverageTable(summary, 97)).toContain('| Branches | 97 | 100 | 97.00 | pass |');
  });

  it('starts with a heading', () => {
    expect(renderCoverageTable(summary).startsWith('### Coverage\n')).toBe(true);
  });
});
