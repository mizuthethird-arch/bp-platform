import { readdirSync, readFileSync } from 'node:fs';

const LIMITS = { seo: 0.9, performance: 0.9, accessibility: 0.95 };
let failed = false;
for (const file of readdirSync(process.argv[2]).filter((name) => name.endsWith('.json'))) {
  const { categories } = JSON.parse(readFileSync(`${process.argv[2]}/${file}`, 'utf8'));
  const line = Object.entries(LIMITS).map(([id, min]) => {
    const score = categories[id].score;
    if (score < min) failed = true;
    return `${id} ${Math.round(score * 100)}${score < min ? ` (needs ${min * 100})` : ''}`;
  });
  console.log(`${file}: ${line.join(', ')}`);
}
if (failed) process.exit(1);
