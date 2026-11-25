interface Metric {
  total: number;
  covered: number;
  pct: number;
}

export interface CoverageSummary {
  total: { lines: Metric; statements: Metric; functions: Metric; branches: Metric };
}

const rows = [
  ['Lines', 'lines'],
  ['Statements', 'statements'],
  ['Functions', 'functions'],
  ['Branches', 'branches'],
] as const;

/** Renders the coverage totals of a vitest json-summary report as a markdown table; a metric under the minimum is marked FAIL. */
export function renderCoverageTable(summary: CoverageSummary, minimum = 98): string {
  const lines = rows.map(([label, key]) => {
    const { covered, total, pct } = summary.total[key];
    return `| ${label} | ${String(covered)} | ${String(total)} | ${pct.toFixed(2)} | ${pct >= minimum ? 'pass' : 'FAIL'} |`;
  });
  return ['### Coverage', '', '| Metric | Covered | Total | % | Gate |', '| --- | --- | --- | --- | --- |', ...lines, ''].join('\n');
}
