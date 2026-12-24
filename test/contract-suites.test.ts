import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CONTRACT_SUITES, contractReport, filesByRepo } from '../scripts/contract-suites.ts';

const PARKED = ['stripe-mock', 'npm-registry', 'secrets'];

describe('contract suites', () => {
  it('has a suite for every mock id of docs/providers.md that a service calls', () => {
    const table = readFileSync('docs/providers.md', 'utf8').split('## 2.')[1]?.split('## 3.')[0] ?? '';
    const ids = [...table.matchAll(/^\| ([a-z0-9-]+) \| bp-/gm)].map((match) => match[1]);
    expect(CONTRACT_SUITES.map((suite) => suite.mock).sort()).toEqual(ids.filter((id) => !PARKED.includes(String(id))).sort());
  });

  it('groups the files of a repo, so each repo is installed once', () => {
    expect(filesByRepo([{ mock: 'a', repo: 'bp-x', files: ['1'] }, { mock: 'b', repo: 'bp-x', files: ['2', '1'] }, { mock: 'c', repo: 'bp-y', files: ['3'] }])).toEqual({
      'bp-x': ['1', '2'],
      'bp-y': ['3'],
    });
  });

  it('writes one row per mock with its result', () => {
    const suites = [{ mock: 'ocr', repo: 'bp-x', files: ['a.test.ts', 'b.test.ts'] }, { mock: 'mail', repo: 'bp-y', files: ['c.test.ts'] }];
    const report = contractReport(suites, { 'bp-x/a.test.ts': { passed: 2, failed: 0 }, 'bp-x/b.test.ts': { passed: 1, failed: 0 }, 'bp-y/c.test.ts': { passed: 1, failed: 1 } });
    expect(report.markdown).toContain('| ocr | bp-x | a.test.ts, b.test.ts | 3 | pass |');
    expect(report.markdown).toContain('| mail | bp-y | c.test.ts | 1 | FAIL |');
    expect(report.ok).toBe(false);
  });

  it('fails a suite that did not run or has no test', () => {
    const suites = [{ mock: 'ocr', repo: 'bp-x', files: ['a.test.ts'] }];
    expect(contractReport(suites, {}).ok).toBe(false);
    expect(contractReport(suites, { 'bp-x/a.test.ts': { passed: 0, failed: 0 } }).ok).toBe(false);
    expect(contractReport(suites, { 'bp-x/a.test.ts': { passed: 1, failed: 0 } }).ok).toBe(true);
  });
});
