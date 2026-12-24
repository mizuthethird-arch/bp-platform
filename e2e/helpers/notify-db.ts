import { readFileSync } from 'node:fs';
import { createConnection } from 'mysql2/promise';

const connect = () =>
  createConnection({
    host: process.env.NOTIFY_DB_HOST ?? '127.0.0.1',
    user: 'notify',
    password: readFileSync(process.env.NOTIFY_DB_PASSWORD_FILE ?? 'secrets/db_password_notify.txt', 'utf8').trim(),
    database: 'notify',
  });

/** Moves the start of an order back in notify's own table, so a late order alert is due without waiting for it. Waits until notify has seen the order. */
export async function ageOrder(orderId: string, minutes: number, timeoutMs = 15_000): Promise<void> {
  const connection = await connect();
  try {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const [result] = await connection.query('UPDATE order_tracking SET created_at = DATE_SUB(created_at, INTERVAL ? MINUTE) WHERE order_id = ?', [minutes, orderId]);
      if ((result as { affectedRows: number }).affectedRows === 1) return;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error(`Notify did not track order ${orderId} within ${timeoutMs} ms`);
  } finally {
    await connection.end();
  }
}

/** The state of one notification, such as "sent" or "delivered". */
export async function notificationStatus(id: string): Promise<string | undefined> {
  const connection = await connect();
  try {
    const [rows] = await connection.query('SELECT status FROM notifications WHERE id = ?', [id]);
    return (rows as { status: string }[])[0]?.status;
  } finally {
    await connection.end();
  }
}
