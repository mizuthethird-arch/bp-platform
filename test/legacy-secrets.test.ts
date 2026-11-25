import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SERVICES, generateSecrets } from '../scripts/gen-secrets.ts';

let root = '';
const read = (path: string) => readFileSync(join(root, path), 'utf8');

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'bp-legacy-'));
  mkdirSync(join(root, 'env'));
  for (const service of [...SERVICES, 'legacy']) writeFileSync(join(root, 'env', `${service}.env.example`), '');
  generateSecrets(root);
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('legacy database', () => {
  it('has its own passwords and a database with a user and a migrator that only touch it', () => {
    const sql = read('mysql/init/01-databases.sql');
    expect(sql).toContain('CREATE DATABASE IF NOT EXISTS `legacy`;');
    expect(sql).toContain(`CREATE USER IF NOT EXISTS 'legacy'@'%' IDENTIFIED BY '${read('secrets/db_password_legacy.txt')}';`);
    expect(sql).toContain("GRANT ALL ON `legacy`.* TO 'legacy_migrator'@'%';");
  });

  it('writes env/legacy.env from its example', () => {
    expect(read('env/legacy.env')).toBe('');
  });
});
