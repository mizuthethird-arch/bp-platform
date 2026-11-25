import { checkReport } from './check-suites.ts';

const [reportPath = 'coverage/test-report.json', testDir = 'test'] = process.argv.slice(2);
const { ok, problems } = checkReport(reportPath, testDir);
for (const problem of problems) console.error(`suite gate: ${problem}`);
process.exitCode = ok ? 0 : 1;
