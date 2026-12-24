import { readFileSync, writeFileSync } from 'node:fs';
import { routeCoverage } from './route-coverage.ts';

const report = routeCoverage(readFileSync('gateway/routes.yaml', 'utf8'), readFileSync('e2e/artifacts/gateway.log', 'utf8'));
writeFileSync('e2e/artifacts/routes.md', report);
console.log(report);
