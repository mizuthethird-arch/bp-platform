import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/** A docker that keeps each database as a file: mysqldump prints the file and mysql writes it. */
const FAKE_DOCKER = `#!/bin/sh
case "$*" in
  *"up -d --wait mysql seaweedfs" | *"up seaweedfs-init") exit 0 ;;
  *" files save "*) echo "$*" >> "$FAKE_DB/../files.log"; [ -z "\${FAKE_NO_FILES:-}" ] || exit 1; echo '[]' > "$BACKUP_DIR/partial/files.json" ;;
  *" files restore "*) echo "$*" >> "$FAKE_DB/../files.log"; [ -z "\${FAKE_NO_FILES:-}" ] || exit 1 ;;
  *mysqldump*) for database; do :; done; cat "$FAKE_DB/$database.sql" ;;
  *schemata*) ls "$FAKE_DB" | sed 's/.sql$//' ;;
  *information_schema.tables*) cat "$FAKE_DB/../tables" ;;
  *"FLUSH BINARY LOGS"*) exit 0 ;;
  *"SHOW BINARY LOGS"*) printf 'binlog.000001\\t10\\tNo\\nbinlog.000002\\t10\\tNo\\n' ;;
  *" cat "*) echo changes ;;
  *) for database; do :; done; cat > "$FAKE_DB/$database.sql"; [ -z "\${FAKE_LOSS:-}" ] || echo lost >> "$FAKE_DB/$database.sql"; [ -z "\${FAKE_CHARSET:-}" ] || sed -i 's/ COLLATE/ CHARACTER SET utf8mb4 COLLATE/' "$FAKE_DB/$database.sql" ;;
esac
`;
const dump = (rows: string) => `CREATE TABLE \`t\` (id INT);\n-- CHANGE REPLICATION SOURCE TO SOURCE_LOG_POS=1;\n${rows}\n-- Dump completed\n`;

let dir = '';
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'bp-backup-'));
  mkdirSync(join(dir, 'db'));
  mkdirSync(join(dir, 'bin'));
  writeFileSync(join(dir, 'bin', 'docker'), FAKE_DOCKER);
  chmodSync(join(dir, 'bin', 'docker'), 0o755);
  writeFileSync(join(dir, 'tables'), '0\n');
  database('ops', dump('INSERT 1'));
  database('venue', dump('INSERT 2'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const database = (name: string, sql: string) => writeFileSync(join(dir, 'db', `${name}.sql`), sql);
const filesLog = () => readFileSync(join(dir, 'files.log'), 'utf8').trim();
const backups = () => (existsSync(join(dir, 'backups')) ? readdirSync(join(dir, 'backups')).filter((name) => name.startsWith('2')) : []);
function run(script: string, env: Record<string, string> = {}, ...args: string[]) {
  const PATH = join(dir, 'bin') + delimiter + (process.env.PATH ?? '');
  const result = spawnSync('bash', [`scripts/${script}.sh`, ...args], {
    encoding: 'utf8',
    env: { ...process.env, PATH, FAKE_DB: join(dir, 'db').replaceAll('\\', '/'), BACKUP_DIR: join(dir, 'backups').replaceAll('\\', '/'), ...env },
  });
  return { status: result.status, out: result.stdout, err: result.stderr };
}

describe('scripts/backup.sh', () => {
  it('keeps a dump of every database, its size and the closed binary logs', () => {
    const { status, out } = run('backup');
    expect(status).toBe(0);
    expect(out).toContain('Backup of 2 databases');
    const [folder = ''] = backups();
    expect(readdirSync(join(dir, 'backups', folder)).sort()).toEqual(['binlogs', 'files.json', 'ops.sql.gz', 'sizes.txt', 'venue.sql.gz']);
    expect(readdirSync(join(dir, 'backups', folder, 'binlogs'))).toEqual(['binlog.000001.gz']);
    expect(readFileSync(join(dir, 'backups', folder, 'sizes.txt'), 'utf8')).toMatch(/^ops \d+\nvenue \d+\n$/);
  });

  it.each([
    ['is empty', '-- Dump completed\n', 'the dump of ops is empty'],
    ['has no tables left', '', 'the dump of ops is cut'],
    ['stops halfway', 'CREATE TABLE `t` (id INT);\n', 'the dump of ops is cut'],
  ])('fails and keeps nothing when a dump %s', (_case, sql, message) => {
    database('ops', sql);
    const { status, err } = run('backup');
    expect(status).toBe(1);
    expect(err).toContain(message);
    expect(backups()).toEqual([]);
  });

  it('fails when a dump is under half the size of the last one, and keeps the last one', () => {
    mkdirSync(join(dir, 'backups', '20260101T000000Z'), { recursive: true });
    writeFileSync(join(dir, 'backups', '20260101T000000Z', 'sizes.txt'), 'ops 100000\nvenue 10\n');
    const { status, err } = run('backup');
    expect(status).toBe(1);
    expect(err).toMatch(/the dump of ops has \d+ bytes and the last one had 100000/);
    expect(backups()).toEqual(['20260101T000000Z']);
  });

  it('saves the photos and invoice files beside the dumps, and compares them with the last backup', () => {
    mkdirSync(join(dir, 'backups', '20260101T000000Z'), { recursive: true });
    run('backup');
    expect(filesLog()).toMatch(/:\/backups files save \/backups\/partial \/backups\/20260101T000000Z$/);
  });

  it('fails and keeps nothing when the photos and invoice files cannot be saved', () => {
    expect(run('backup', { FAKE_NO_FILES: '1' })).toMatchObject({ status: 1, err: expect.stringContaining('the photos and invoice files were not saved') as string });
    expect(backups()).toEqual([]);
  });

  it('fails when MySQL answers no database', () => {
    rmSync(join(dir, 'db', 'ops.sql'));
    rmSync(join(dir, 'db', 'venue.sql'));
    expect(run('backup')).toMatchObject({ status: 1, err: expect.stringContaining('there is no database') as string });
  });

  it('keeps the last seven backups', () => {
    for (let day = 1; day <= 8; day++) mkdirSync(join(dir, 'backups', `2026010${day}T000000Z`), { recursive: true });
    expect(run('backup').status).toBe(0);
    expect(backups()).toHaveLength(7);
    expect(backups()).not.toContain('20260102T000000Z');
  });
});

describe('scripts/restore.sh', () => {
  it('loads the last backup and proves that each database is equal to it', () => {
    run('backup');
    database('ops', '');
    const { status, out } = run('restore');
    expect(status).toBe(0);
    expect(out).toContain('Restored 2 databases');
    expect(readFileSync(join(dir, 'db', 'ops.sql'), 'utf8')).toBe(dump('INSERT 1'));
  });

  it('puts back the photos and invoice files of the same backup', () => {
    run('backup');
    run('restore');
    expect(filesLog()).toMatch(new RegExp(`files restore /backups/${backups()[0]}$`));
  });

  it('loads no database when the photos and invoice files cannot be restored', () => {
    run('backup');
    database('ops', '');
    expect(run('restore', { FAKE_NO_FILES: '1' })).toMatchObject({ status: 1, err: expect.stringContaining('the photos and invoice files were not restored') as string });
    expect(readFileSync(join(dir, 'db', 'ops.sql'), 'utf8')).toBe('');
  });

  it('restores the databases of a backup made before files were saved', () => {
    run('backup');
    rmSync(join(dir, 'backups', backups()[0] ?? '', 'files.json'));
    const { status, out } = run('restore');
    expect(status).toBe(0);
    expect(out).toContain('This backup has no photos nor invoice files');
  });

  it('accepts the CHARACTER SET that MySQL writes next to the COLLATE of a loaded column', () => {
    database('ops', 'CREATE TABLE `t` (\n  `id` char(36) COLLATE utf8mb4_unicode_ci\n);\n-- Dump completed\n');
    run('backup');
    expect(run('restore', { FAKE_CHARSET: '1' }).status).toBe(0);
  });

  it('refuses a volume that has tables, and touches nothing', () => {
    run('backup');
    database('ops', dump('newer'));
    writeFileSync(join(dir, 'tables'), '3\n');
    const { status, err } = run('restore');
    expect(status).toBe(1);
    expect(err).toContain('ops already has 3 tables');
    expect(readFileSync(join(dir, 'db', 'ops.sql'), 'utf8')).toBe(dump('newer'));
  });

  it('fails when a database is not equal to its backup', () => {
    run('backup');
    expect(run('restore', { FAKE_LOSS: '1' })).toMatchObject({ status: 1, err: expect.stringContaining('ops is not equal to its backup') as string });
  });

  it('fails when there is no backup, or not the one asked for', () => {
    expect(run('restore').err).toContain('there is no backup');
    expect(run('restore', {}, '20260101T000000Z').err).toContain('there is no backup in');
  });
});
