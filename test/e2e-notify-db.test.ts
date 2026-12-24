import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const query = vi.fn();
const end = vi.fn();
const createConnection = vi.fn();

vi.mock('mysql2/promise', () => ({ createConnection }));

const { ageOrder, notificationStatus } = await import('../e2e/helpers/notify-db.ts');

beforeEach(() => {
  query.mockReset();
  end.mockReset();
  createConnection.mockReset().mockResolvedValue({ query, end });
  const file = join(mkdtempSync(join(tmpdir(), 'notify-db-')), 'db_password_notify.txt');
  writeFileSync(file, 'secret-from-file\n');
  process.env.NOTIFY_DB_PASSWORD_FILE = file;
  process.env.NOTIFY_DB_HOST = 'mysql';
});
afterEach(() => {
  delete process.env.NOTIFY_DB_PASSWORD_FILE;
  delete process.env.NOTIFY_DB_HOST;
});

describe('ageOrder', () => {
  it('connects as the notify user and moves the order back by the given minutes', async () => {
    query.mockResolvedValue([{ affectedRows: 1 }]);
    await ageOrder('ord-1', 11);
    expect(createConnection).toHaveBeenCalledWith({
      host: 'mysql',
      user: 'notify',
      password: 'secret-from-file',
      database: 'notify',
    });
    expect(query.mock.calls[0]?.[1]).toEqual([11, 'ord-1']);
    expect(end).toHaveBeenCalledOnce();
  });

  it('waits until notify has tracked the order', async () => {
    query.mockResolvedValueOnce([{ affectedRows: 0 }]).mockResolvedValueOnce([{ affectedRows: 1 }]);
    await ageOrder('ord-2', 11);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('throws after the timeout and still closes the connection', async () => {
    query.mockResolvedValue([{ affectedRows: 0 }]);
    await expect(ageOrder('missing', 11, 300)).rejects.toThrow('Notify did not track order missing within 300 ms');
    expect(end).toHaveBeenCalledOnce();
  });

  it('uses 127.0.0.1 and secrets/db_password_notify.txt of the current folder when no variable is set', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'notify-db-repo-'));
    mkdirSync(join(folder, 'secrets'));
    writeFileSync(join(folder, 'secrets', 'db_password_notify.txt'), 'local-secret');
    delete process.env.NOTIFY_DB_HOST;
    delete process.env.NOTIFY_DB_PASSWORD_FILE;
    query.mockResolvedValue([{ affectedRows: 1 }]);
    const previous = process.cwd();
    process.chdir(folder);
    try {
      await ageOrder('ord-3', 11);
    } finally {
      process.chdir(previous);
    }
    expect(createConnection).toHaveBeenCalledWith(expect.objectContaining({ host: '127.0.0.1', password: 'local-secret' }));
  });
});

describe('notificationStatus', () => {
  it('answers the state of one notification and closes the connection', async () => {
    query.mockResolvedValue([[{ status: 'delivered' }]]);
    expect(await notificationStatus('n-1')).toBe('delivered');
    expect(query.mock.calls[0]?.[1]).toEqual(['n-1']);
    expect(end).toHaveBeenCalledOnce();
  });

  it('answers undefined for a notification that does not exist', async () => {
    query.mockResolvedValue([[]]);
    expect(await notificationStatus('missing')).toBeUndefined();
  });
});
