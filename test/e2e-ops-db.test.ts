import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const query = vi.fn();
const end = vi.fn();
const createConnection = vi.fn();

vi.mock('mysql2/promise', () => ({ createConnection }));

const { waitForAuditRow } = await import('../e2e/helpers/ops-db.ts');

beforeEach(() => {
  query.mockReset();
  end.mockReset();
  createConnection.mockReset().mockResolvedValue({ query, end });
  const file = join(mkdtempSync(join(tmpdir(), 'ops-db-')), 'db_password_ops.txt');
  writeFileSync(file, 'secret-from-file\n');
  process.env.OPS_DB_PASSWORD_FILE = file;
  process.env.OPS_DB_HOST = 'mysql';
});
afterEach(() => {
  delete process.env.OPS_DB_PASSWORD_FILE;
  delete process.env.OPS_DB_HOST;
});

describe('waitForAuditRow', () => {
  it('connects as the ops user with the password from the secret file and returns the row', async () => {
    const row = { id: 'a1', service: 'venue', action: 'venue.pause', actor_id: 's1', data: {} };
    query.mockResolvedValue([[row]]);
    expect(await waitForAuditRow('a1')).toEqual(row);
    expect(createConnection).toHaveBeenCalledWith({
      host: 'mysql',
      user: 'ops',
      password: 'secret-from-file',
      database: 'ops',
    });
    expect(query.mock.calls[0]?.[1]).toEqual(['a1']);
    expect(end).toHaveBeenCalledOnce();
  });

  it('polls until the row appears', async () => {
    const row = { id: 'a2', service: 'venue', action: 'venue.resume', actor_id: null, data: {} };
    query.mockResolvedValueOnce([[]]).mockResolvedValueOnce([[row]]);
    expect(await waitForAuditRow('a2')).toEqual(row);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('throws after the timeout and still closes the connection', async () => {
    query.mockResolvedValue([[]]);
    await expect(waitForAuditRow('missing', 300)).rejects.toThrow('No audit_log row missing appeared within 300 ms');
    expect(end).toHaveBeenCalledOnce();
  });

  it('uses 127.0.0.1 and secrets/db_password_ops.txt of the current folder when no variable is set', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'ops-db-repo-'));
    mkdirSync(join(folder, 'secrets'));
    writeFileSync(join(folder, 'secrets', 'db_password_ops.txt'), 'local-secret');
    delete process.env.OPS_DB_HOST;
    delete process.env.OPS_DB_PASSWORD_FILE;
    query.mockResolvedValue([[{ id: 'a3' }]]);
    const previous = process.cwd();
    process.chdir(folder);
    try {
      await waitForAuditRow('a3');
    } finally {
      process.chdir(previous);
    }
    expect(createConnection).toHaveBeenCalledWith(expect.objectContaining({ host: '127.0.0.1', password: 'local-secret' }));
  });
});
