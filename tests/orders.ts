import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const DAY_MS = 86_400_000;

/** Calls the platform with curl, which resolves bp.localhost on every system. Throws on 4xx and 5xx. */
export function callPlatform<T>(method: string, path: string, body?: object, headers: Record<string, string> = {}): Promise<T> {
  const send = body ? ['-H', 'Content-Type: application/json', '--data-binary', '@-'] : [];
  const extra = Object.entries(headers).flatMap(([name, value]) => ['-H', `${name}: ${value}`]);
  const args = ['-sSkf', '-m', '20', '-X', method, ...extra, ...send, `https://bp.localhost/api/v1${path}`];
  return new Promise((resolve, reject) => {
    const curl = execFile('curl', args, { encoding: 'utf8' }, (error, out) => (error ? reject(error) : resolve(JSON.parse(out) as T)));
    curl.stdin?.end(body ? JSON.stringify(body) : '');
  });
}

interface Menu {
  categories: { items: { is_available: boolean; variants: { id: string }[] }[] }[];
}

/** The first dish that can be ordered now. */
export async function availableVariant(): Promise<string> {
  const { categories } = await callPlatform<Menu>('GET', '/menu');
  const variant = categories.flatMap(({ items }) => items).find((item) => item.is_available)?.variants[0]?.id;
  if (!variant) throw new Error('No dish is available');
  return variant;
}

/** One entry for each free place in the pickup slots of the coming week, so a test can place many orders. */
export async function freePlaces(): Promise<string[]> {
  const places: string[] = [];
  for (let ahead = 1; ahead <= 7; ahead += 1) {
    const day = new Date(Date.now() + ahead * DAY_MS).toISOString().slice(0, 10);
    const { slots } = await callPlatform<{ slots: { starts_at: string; remaining: number }[] }>('GET', `/pickup-slots?date=${day}`);
    places.push(...slots.flatMap(({ starts_at, remaining }) => Array<string>(remaining).fill(starts_at)));
  }
  return places;
}

export interface GuestOrder {
  variant: string;
  pickup: string;
  name: string;
}

/** Places a guest order of one dish and returns its id. */
export async function placeOrder({ variant, pickup, name }: GuestOrder, headers: Record<string, string> = {}): Promise<string> {
  const order = { items: [{ variant_id: variant, qty: 1 }], pickup, customer_name: name };
  return (await callPlatform<{ id: string }>('POST', '/orders', order, { 'Idempotency-Key': randomUUID(), ...headers })).id;
}
