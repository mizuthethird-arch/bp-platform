import { readdirSync, readFileSync } from 'node:fs';
import { checkSuites, type SuiteCheck } from '@barpraza/testing';
import { z } from 'zod';

const reportSchema = z.object({
  testResults: z.array(z.object({ name: z.string() })),
  numFailedTestSuites: z.number(),
  numPendingTestSuites: z.number(),
  numPendingTests: z.number(),
  numTodoTests: z.number(),
});

/** Counts the *.test.ts files under a folder, sub folders included; 0 when the folder is missing. */
export function countTestFiles(dir: string): number {
  try {
    return readdirSync(dir, { withFileTypes: true, recursive: true }).filter((e) => e.isFile() && e.name.endsWith('.test.ts')).length;
  } catch {
    return 0;
  }
}

/** Runs the suite gate of @barpraza/testing on a vitest JSON report, expecting every test file in testDir to have run. */
export function checkReport(reportPath: string, testDir: string): SuiteCheck {
  try {
    const report = reportSchema.parse(JSON.parse(readFileSync(reportPath, 'utf8')));
    return checkSuites(report, countTestFiles(testDir));
  } catch (error) {
    return { ok: false, problems: [`cannot read the test report ${reportPath}: ${String(error)}`] };
  }
}
