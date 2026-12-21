import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const FILE = join(tmpdir(), 'bp-e2e-shared-customer.json');
const PASSWORD = 'Str0ng!Pass#1';

type Call = (method: string, path: string, body?: object) => Promise<{ status: number; body?: unknown }>;

/**
 * Signs the page in as one customer account shared by the specs of a run. The first spec registers it,
 * so the whole run stays under the identity limit of 10 customer sign-ups per IP per hour.
 */
export async function signInSharedCustomer(call: Call): Promise<void> {
  if (existsSync(FILE)) {
    const saved = JSON.parse(readFileSync(FILE, 'utf8')) as { email: string };
    if ((await call('POST', '/auth/login', { email: saved.email, password: PASSWORD })).status === 200) return;
  }
  const email = `compartido-${randomUUID().slice(0, 8)}@example.com`;
  const created = await call('POST', '/auth/register', {
    email,
    password: PASSWORD,
    display_name: 'Cliente e2e',
    consents: { terms: true },
  });
  if (created.status !== 201) {
    throw new Error(`customer sign-up answered ${String(created.status)} ${JSON.stringify(created.body)}`);
  }
  writeFileSync(FILE, JSON.stringify({ email }));
}
