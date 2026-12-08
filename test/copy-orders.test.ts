import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

describe('scripts/copy-orders-from-legacy.sh', () => {
  const result = spawnSync('bash', ['scripts/copy-orders-from-legacy.sh'], {
    encoding: 'utf8',
    env: { ...process.env, PLATFORM_DRY_RUN: '1' },
  });

  it('copies the monolith orders column by column without overwriting rows', () => {
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/^INSERT IGNORE INTO ordering\.orders \(id, venue_id, number,/);
    expect(result.stdout).toContain('FROM legacy.ordering_orders;');
  });
});
