import { callJson } from './http.ts';

const base = () => process.env.MAILPIT_URL ?? 'http://127.0.0.1:8025';

interface Search {
  messages: { ID: string }[];
}

/** Deletes every message, so the next one read is the one the test is about to cause. */
export async function clearMailbox(): Promise<void> {
  await callJson(`${base()}/api/v1/messages`, { method: 'DELETE' });
}

/** The plain-text body of the newest message sent to the address. Waits for it, because services send mail after they answer. */
export async function latestMailTo(address: string, timeoutMs = 10_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const found = await callJson<Search>(`${base()}/api/v1/search?query=${encodeURIComponent(`to:${address}`)}`);
    const newest = found.messages[0];
    if (newest) return (await callJson<{ Text: string }>(`${base()}/api/v1/message/${newest.ID}`)).Text;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`No mail to ${address} reached Mailpit within ${timeoutMs} ms`);
}

/** The six digits of the sign-in code, written as "123 456", in the newest mail to the address. */
export async function readSignInCode(address: string, timeoutMs?: number): Promise<string> {
  const match = /\b(\d{3}) (\d{3})\b/.exec(await latestMailTo(address, timeoutMs));
  if (!match) throw new Error('The mail has no six-digit code');
  return `${match[1]}${match[2]}`;
}
