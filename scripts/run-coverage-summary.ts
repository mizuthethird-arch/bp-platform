import { readFileSync } from 'node:fs';
import { renderCoverageTable, type CoverageSummary } from './coverage-summary.ts';

const path = process.argv[2] ?? 'coverage/coverage-summary.json';
const summary = JSON.parse(readFileSync(path, 'utf8')) as CoverageSummary;
console.log(renderCoverageTable(summary));
