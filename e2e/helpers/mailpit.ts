import { callJson } from './http.ts';

const base = () => process.env.MAILPIT_URL ?? 'http://127.0.0.1:8025';

interface Search {
  messages: { ID: string }[];
}

/** Deletes every message, so the next one read is the one the test is about to cause. */
export async function clearMailbox(): Promise<void> {
  await callJson(`${base()}/api/v1/messages`, { method: 'DELETE' });
}

const search = (address: string) => callJson<Search>(`${base()}/api/v1/search?query=${encodeURIComponent(`to:${address}`)}`);
const textOf = async ({ ID }: { ID: string }) => (await callJson<{ Text: string }>(`${base()}/api/v1/message/${ID}`)).Text;

/** The text of every mail to the address. Use it when several mails can arrive in any order. */
export async function mailsTo(address: string): Promise<string[]> {
  return Promise.all((await search(address)).messages.map(textOf));
}

/** The plain-text body of the newest message sent to the address. Waits for it, because services send mail after they answer. */
export async function latestMailTo(address: string, timeoutMs = 10_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const newest = (await search(address)).messages[0];
    if (newest) return textOf(newest);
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
