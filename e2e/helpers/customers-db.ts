import { readFileSync } from 'node:fs';
import { createConnection } from 'mysql2/promise';

/** The export link that customers published for an email, read from its outbox. Only for the local test stack. */
export async function exportUrlFor(email: string): Promise<string> {
  const connection = await createConnection({
    host: process.env.CUSTOMERS_DB_HOST ?? '127.0.0.1',
    user: 'customers',
    password: readFileSync(process.env.CUSTOMERS_DB_PASSWORD_FILE ?? 'secrets/db_password_customers.txt', 'utf8').trim(),
    database: 'customers',
  });
  try {
    const [rows] = await connection.query<any[]>("SELECT payload FROM outbox WHERE type = 'customer.export_ready' ORDER BY occurred_at DESC LIMIT 50");
    for (const row of rows) {
      const event = typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload;
      if (event.data.email === email) return String(event.data.export_url);
    }
    return '';
  } finally {
    await connection.end();
  }
}
