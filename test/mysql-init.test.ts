import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SERVICES, SERVICES_WITH_DB, generateSecrets } from '../scripts/gen-secrets.ts';

let root = '';
const read = (path: string) => readFileSync(join(root, path), 'utf8');

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'bp-mysql-'));
  mkdirSync(join(root, 'env'));
  for (const service of SERVICES) writeFileSync(join(root, 'env', `${service}.env.example`), '');
  generateSecrets(root);
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('MySQL secrets', () => {
  it('writes the root password and one different migrator password per database', () => {
    expect(read('secrets/mysql_root_password.txt').length).toBeGreaterThanOrEqual(24);
    const passwords = SERVICES_WITH_DB.map((service) => read(`secrets/db_migrator_password_${service}.txt`));
    expect(new Set(passwords).size).toBe(SERVICES_WITH_DB.length);
    for (const service of SERVICES_WITH_DB) {
      expect(read(`secrets/db_migrator_password_${service}.txt`)).not.toBe(read(`secrets/db_password_${service}.txt`));
    }
  });
});

describe('mysql/init/01-databases.sql', () => {
  it('creates one database per service that has one, and none for gateway or realtime', () => {
    const sql = read('mysql/init/01-databases.sql');
    for (const service of SERVICES_WITH_DB) expect(sql).toContain(`CREATE DATABASE IF NOT EXISTS \`${service}\`;`);
    expect(sql).not.toContain('`gateway`');
    expect(sql).not.toContain('`realtime`');
  });

  it('creates the service user with rows only, and its migrator with ALL, each on its own database', () => {
    const sql = read('mysql/init/01-databases.sql');
    for (const service of SERVICES_WITH_DB) {
      const own = read(`secrets/db_password_${service}.txt`);
      const migrator = read(`secrets/db_migrator_password_${service}.txt`);
      expect(sql).toContain(`CREATE USER IF NOT EXISTS '${service}'@'%' IDENTIFIED BY '${own}';`);
      expect(sql).toContain(`GRANT SELECT, INSERT, UPDATE, DELETE, LOCK TABLES ON \`${service}\`.* TO '${service}'@'%';`);
      expect(sql).toContain(`CREATE USER IF NOT EXISTS '${service}_migrator'@'%' IDENTIFIED BY '${migrator}';`);
      expect(sql).toContain(`GRANT ALL ON \`${service}\`.* TO '${service}_migrator'@'%';`);
    }
  });

  it('never grants ALL on every database', () => {
    expect(read('mysql/init/01-databases.sql')).not.toMatch(/GRANT ALL[^;]*ON \*\.\*/);
  });

  it('is rewritten from the current secrets every time', () => {
    writeFileSync(join(root, 'secrets/db_password_ops.txt'), 'rotated');
    generateSecrets(root);
    expect(read('mysql/init/01-databases.sql')).toContain("'ops'@'%' IDENTIFIED BY 'rotated'");
  });
});
