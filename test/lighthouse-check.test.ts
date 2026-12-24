import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function check(runs: Record<string, number | null>) {
  const folder = mkdtempSync(join(tmpdir(), 'lighthouse-'));
  for (const [name, performance] of Object.entries(runs)) {
    const categories = { seo: { score: 1 }, performance: { score: performance }, accessibility: { score: 1 } };
    writeFileSync(join(folder, `${name}.json`), JSON.stringify({ categories }));
  }
  return spawnSync(process.execPath, ['scripts/lighthouse-check.mjs', folder], { encoding: 'utf8' });
}

describe('the Lighthouse check', () => {
  it('takes the median of the runs of each page', () => {
    const { status, stdout } = check({ 'carta.1': 0.8, 'carta.2': 0.95, 'carta.3': 0.92, 'gl-carta.1': 0.9, 'gl-carta.2': 0.9, 'gl-carta.3': 0.9 });
    expect(stdout).toBe('carta: seo 100, performance 92, accessibility 100\ngl-carta: seo 100, performance 90, accessibility 100\n');
    expect(status).toBe(0);
  });

  it('fails when most runs of a page are under the limit', () => {
    const { status, stdout } = check({ 'carta.1': 0.89, 'carta.2': 0.99, 'carta.3': 0.85 });
    expect(stdout).toContain('performance 89 (needs 90)');
    expect(status).toBe(1);
  });

  it('fails without a score or without any page', () => {
    expect(check({ 'carta.1': null }).status).toBe(1);
    expect(check({}).status).toBe(1);
  });
});
