import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CONTRACT_SUITES, contractReport, filesByRepo, type FileResult } from './contract-suites.ts';

interface VitestReport {
  testResults: { name: string; assertionResults: { status: string }[] }[];
}

const output = resolve('e2e/artifacts');
mkdirSync(output, { recursive: true });
const results: Record<string, FileResult> = {};

for (const [repo, files] of Object.entries(filesByRepo(CONTRACT_SUITES))) {
  const cwd = resolve('..', repo);
  const report = `${output}/contracts-${repo}.json`;
  const run = (...args: string[]) => spawnSync('pnpm', args, { cwd, stdio: 'inherit', env: { ...process.env, CI: 'true', CONTRACT_TARGET: 'mock' } });
  if (run('install', '--frozen-lockfile').status !== 0) throw new Error(`${repo} did not install`);
  run('exec', 'vitest', 'run', ...files, '--reporter=default', '--reporter=json', `--outputFile.json=${report}`);
  for (const { name, assertionResults } of (JSON.parse(readFileSync(report, 'utf8')) as VitestReport).testResults) {
    const passed = assertionResults.filter((test) => test.status === 'passed').length;
    results[name.slice(cwd.length - repo.length)] = { passed, failed: assertionResults.length - passed };
  }
}

const { markdown, ok } = contractReport(CONTRACT_SUITES, results);
writeFileSync(`${output}/contracts.md`, markdown);
console.log(markdown);
process.exitCode = ok ? 0 : 1;
