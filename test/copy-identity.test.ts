import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const run = () =>
  spawnSync('bash', ['scripts/copy-identity-from-legacy.sh'], { encoding: 'utf8', env: { ...process.env, PLATFORM_DRY_RUN: '1' } });

describe('scripts/copy-identity-from-legacy.sh', () => {
  it('copies the venue reference and every identity table without overwriting rows', () => {
    const result = run();
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('INSERT IGNORE INTO identity.venues (id, name, created_at) SELECT id, name, created_at FROM legacy.venue_venues;');
    for (const table of ['users', 'staff_members', 'sessions', 'roles', 'role_permissions', 'devices', 'device_tokens', 'staff_pins', 'magic_links']) {
      expect(result.stdout).toContain(`INSERT IGNORE INTO identity.${table} SELECT * FROM legacy.identity_${table};`);
    }
  });

  it('copies the parents before their children', () => {
    const { stdout } = run();
    expect(stdout.indexOf('identity.users ')).toBeLessThan(stdout.indexOf('identity.staff_members '));
    expect(stdout.indexOf('identity.staff_members ')).toBeLessThan(stdout.indexOf('identity.sessions '));
  });
});
