import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const query = vi.fn();
const end = vi.fn();
const createConnection = vi.fn();
vi.mock('mysql2/promise', () => ({ createConnection }));

const { exportUrlFor } = await import('../e2e/helpers/customers-db.ts');
const { expireOnlinePayment, orderState } = await import('../e2e/helpers/ordering-db.ts');
const { resetShifts } = await import('../e2e/helpers/payments-db.ts');

const folder = mkdtempSync(join(tmpdir(), 'e2e-databases-'));

beforeEach(() => {
  query.mockReset().mockResolvedValue([[]]);
  end.mockReset();
  createConnection.mockReset().mockResolvedValue({ query, end });
  for (const name of ['customers', 'ordering', 'payments']) {
    const file = join(folder, `${name}.txt`);
    writeFileSync(file, `${name}-secret\n`);
    vi.stubEnv(`${name.toUpperCase()}_DB_PASSWORD_FILE`, file);
  }
});
afterEach(() => vi.unstubAllEnvs());

describe.each([
  ['customers', () => exportUrlFor('ana@example.com')],
  ['ordering', () => orderState('o1')],
  ['payments', () => resetShifts()],
])('the database of %s', (name, run) => {
  it('is opened with its own user, on this computer or on the host of the variable', async () => {
    await run();
    expect(createConnection).toHaveBeenLastCalledWith({ host: '127.0.0.1', user: name, password: `${name}-secret`, database: name });
    vi.stubEnv(`${name.toUpperCase()}_DB_HOST`, 'mysql');
    await run();
    expect(createConnection).toHaveBeenLastCalledWith(expect.objectContaining({ host: 'mysql' }));
  });

  it('is closed when the query fails', async () => {
    query.mockRejectedValue(new Error('gone'));
    await expect(run()).rejects.toThrow('gone');
    expect(end).toHaveBeenCalledOnce();
  });

  it('has its password in secrets/ when no variable is set', async () => {
    vi.stubEnv(`${name.toUpperCase()}_DB_PASSWORD_FILE`, undefined);
    vi.spyOn(process, 'cwd').mockReturnValue(folder);
    await run().catch((error: Error) => expect(error.message).toContain(`db_password_${name}.txt`));
    vi.restoreAllMocks();
  });
});

describe('exportUrlFor', () => {
  it('answers the link of that email, from an event stored as text or as JSON', async () => {
    const event = (email: string, export_url: string) => ({ data: { email, export_url } });
    query.mockResolvedValue([[{ payload: event('eva@example.com', '/eva') }, { payload: JSON.stringify(event('ana@example.com', '/ana')) }]]);
    expect(await exportUrlFor('ana@example.com')).toBe('/ana');
    expect(await exportUrlFor('eva@example.com')).toBe('/eva');
    expect(await exportUrlFor('nobody@example.com')).toBe('');
  });
});

describe('the orders', () => {
  it('answers the status and the cancel reason', async () => {
    query.mockResolvedValueOnce([[{ status: 'cancelled', cancel_reason: 'payment_failed' }]]);
    expect(await orderState('o1')).toEqual({ status: 'cancelled', cancel_reason: 'payment_failed' });
    query.mockResolvedValueOnce([[{ status: 'new', cancel_reason: null }]]);
    expect(await orderState('o1')).toEqual({ status: 'new', cancel_reason: null });
  });

  it('moves only the payment deadline of that order to the past', async () => {
    await expireOnlinePayment('o1');
    expect(query).toHaveBeenCalledWith(expect.stringContaining("step = 'awaiting_payment'"), ['o1']);
  });
});

it('resetShifts deletes the shifts', async () => {
  await resetShifts();
  expect(query).toHaveBeenCalledWith('DELETE FROM shifts');
});
