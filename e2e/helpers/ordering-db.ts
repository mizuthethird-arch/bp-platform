import { readFileSync } from 'node:fs';
import { createConnection, type RowDataPacket } from 'mysql2/promise';

/** Opens a connection as the ordering database user and closes it after the work. Only for the local stack. */
export async function withOrdering<T>(work: (connection: Awaited<ReturnType<typeof createConnection>>) => Promise<T>): Promise<T> {
  const connection = await createConnection({
    host: process.env.ORDERING_DB_HOST ?? '127.0.0.1',
    user: 'ordering',
    password: readFileSync(process.env.ORDERING_DB_PASSWORD_FILE ?? 'secrets/db_password_ordering.txt', 'utf8').trim(),
    database: 'ordering',
  });
  try {
    return await work(connection);
  } finally {
    await connection.end();
  }
}

/** The status and cancel reason of an order, read with the ordering database user. Only for the local test stack. */
export const orderState = (orderId: string): Promise<{ status: string; cancel_reason: string | null }> =>
  withOrdering(async (connection) => {
    const [rows] = await connection.query<RowDataPacket[]>('SELECT status, cancel_reason FROM orders WHERE id = ?', [orderId]);
    return { status: String(rows[0]?.['status']), cancel_reason: (rows[0]?.['cancel_reason'] as string | null) ?? null };
  });

/** Moves the online payment deadline of an order to the past, so the next saga sweep times it out. */
export const expireOnlinePayment = (orderId: string): Promise<void> =>
  withOrdering(async (connection) => {
    await connection.query(
      "UPDATE order_sagas SET deadline_at = NOW(3) - INTERVAL 1 SECOND WHERE order_id = ? AND step = 'awaiting_payment'",
      [orderId],
    );
  });
