import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { routeCoverage } from './route-coverage.ts';

const log = execFileSync('docker', ['compose', 'logs', '--no-color', '--no-log-prefix', 'gateway'], { encoding: 'utf8', maxBuffer: 1024 ** 3 });
const report = routeCoverage(readFileSync('gateway/routes.yaml', 'utf8'), log);
mkdirSync('e2e/artifacts', { recursive: true });
writeFileSync('e2e/artifacts/routes.md', report);
console.log(report);
