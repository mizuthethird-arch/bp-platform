import { readFileSync } from 'node:fs';
import { createConnection } from 'mysql2/promise';

/** Deletes every shift with the payments database user, so a run can open today's shift again. Only for the local test stack. */
export async function resetShifts(): Promise<void> {
  const connection = await createConnection({
    host: process.env.PAYMENTS_DB_HOST ?? '127.0.0.1',
    user: 'payments',
    password: readFileSync(process.env.PAYMENTS_DB_PASSWORD_FILE ?? 'secrets/db_password_payments.txt', 'utf8').trim(),
    database: 'payments',
  });
  try {
    await connection.query('DELETE FROM shifts');
  } finally {
    await connection.end();
  }
}
