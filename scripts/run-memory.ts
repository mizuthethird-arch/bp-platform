import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { memoryReport } from './memory.ts';

const stats = execFileSync('docker', ['stats', '--no-stream', '--format', '{{.Name}}\t{{.MemUsage}}'], { encoding: 'utf8' });
const report = memoryReport(stats);
mkdirSync('e2e/artifacts', { recursive: true });
writeFileSync('e2e/artifacts/memory.md', report);
console.log(report);
