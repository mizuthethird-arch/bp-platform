import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkReport, countTestFiles } from '../scripts/check-suites.ts';

let dir = '';

function writeReport(overrides: Record<string, unknown> = {}, files = ['a.test.ts', 'sub/b.test.ts']): string {
  const report = {
    testResults: files.map((name) => ({ name })),
    numFailedTestSuites: 0,
    numPendingTestSuites: 0,
    numPendingTests: 0,
    numTodoTests: 0,
    ...overrides,
  };
  const path = join(dir, 'report.json');
  writeFileSync(path, JSON.stringify(report));
  return path;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'suites-'));
  mkdirSync(join(dir, 'test', 'sub'), { recursive: true });
  writeFileSync(join(dir, 'test', 'a.test.ts'), '');
  writeFileSync(join(dir, 'test', 'sub', 'b.test.ts'), '');
  writeFileSync(join(dir, 'test', 'helper.ts'), '');
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('countTestFiles', () => {
  it('counts only *.test.ts files, in sub folders too', () => {
    expect(countTestFiles(join(dir, 'test'))).toBe(2);
  });

  it('returns 0 when the folder does not exist', () => {
    expect(countTestFiles(join(dir, 'missing'))).toBe(0);
  });
});

describe('checkReport', () => {
  it('passes a clean run where every file ran', () => {
    expect(checkReport(writeReport(), join(dir, 'test'))).toEqual({ ok: true, problems: [] });
  });

  it('fails when a test is skipped', () => {
    const result = checkReport(writeReport({ numPendingTests: 1 }), join(dir, 'test'));
    expect(result.ok).toBe(false);
    expect(result.problems).toEqual(['1 test skipped']);
  });

  it('fails when a test is marked todo', () => {
    expect(checkReport(writeReport({ numTodoTests: 2 }), join(dir, 'test')).problems).toEqual(['2 tests marked todo']);
  });

  it('fails when a test file did not run', () => {
    const result = checkReport(writeReport({}, ['a.test.ts']), join(dir, 'test'));
    expect(result.problems).toEqual(['expected 2 test files, ran 1']);
  });

  it('fails when the report file is missing', () => {
    const result = checkReport(join(dir, 'nope.json'), join(dir, 'test'));
    expect(result.ok).toBe(false);
    expect(result.problems[0]).toMatch(/cannot read/);
  });

  it('fails when the report is not valid JSON', () => {
    const path = join(dir, 'bad.json');
    writeFileSync(path, 'not json');
    expect(checkReport(path, join(dir, 'test')).problems[0]).toMatch(/cannot read/);
  });
});
