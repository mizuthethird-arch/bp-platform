import { readdirSync, readFileSync } from 'node:fs';

const LIMITS = { seo: 0.9, performance: 0.9, accessibility: 0.95 };
const folder = process.argv[2];
const files = readdirSync(folder).filter((name) => name.endsWith('.json'));
const pages = [...new Set(files.map((name) => name.split('.')[0]))];
const median = (scores) => scores.sort((a, b) => a - b)[Math.floor(scores.length / 2)];

let failed = pages.length === 0;
for (const page of pages) {
  const runs = files.filter((name) => name.split('.')[0] === page).map((name) => JSON.parse(readFileSync(`${folder}/${name}`, 'utf8')).categories);
  const line = Object.entries(LIMITS).map(([id, min]) => {
    const score = median(runs.map((categories) => categories[id].score));
    if (!(score >= min)) failed = true;
    return `${id} ${Math.round(score * 100)}${score >= min ? '' : ` (needs ${min * 100})`}`;
  });
  console.log(`${page}: ${line.join(', ')}`);
}
if (failed) process.exit(1);
