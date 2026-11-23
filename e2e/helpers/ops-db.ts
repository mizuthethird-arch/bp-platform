import { readFileSync } from 'node:fs';
import { createConnection } from 'mysql2/promise';

export interface AuditLogRow {
  id: string;
  service: string;
  action: string;
  actor_id: string | null;
  data: Record<string, string>;
}

/** Reads one ops.audit_log row by id with the ops database user. Waits for it, because the ops consumer stores it after the broker delivers it. */
export async function waitForAuditRow(id: string, timeoutMs = 15_000): Promise<AuditLogRow> {
  const connection = await createConnection({
    host: process.env.OPS_DB_HOST ?? '127.0.0.1',
    user: 'ops',
    password: readFileSync(process.env.OPS_DB_PASSWORD_FILE ?? 'secrets/db_password_ops.txt', 'utf8').trim(),
    database: 'ops',
  });
  try {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const [rows] = await connection.query('SELECT id, service, action, actor_id, data FROM audit_log WHERE id = ?', [id]);
      const found = (rows as AuditLogRow[])[0];
      if (found) return found;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error(`No audit_log row ${id} appeared within ${timeoutMs} ms`);
  } finally {
    await connection.end();
  }
}
