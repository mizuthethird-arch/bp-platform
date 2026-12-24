import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

/** Calls the platform with curl, which resolves bp.localhost on every system. Throws on 4xx and 5xx. */
export function callPlatform<T>(method: string, path: string, body?: object, headers: Record<string, string> = {}): T {
  const send = body ? ['-H', 'Content-Type: application/json', '--data-binary', '@-'] : [];
  const extra = Object.entries(headers).flatMap(([name, value]) => ['-H', `${name}: ${value}`]);
  const out = execFileSync('curl', ['-sSkf', '-m', '20', '-X', method, ...extra, ...send, `https://bp.localhost/api/v1${path}`], {
    encoding: 'utf8',
    input: body ? JSON.stringify(body) : '',
  });
  return JSON.parse(out) as T;
}

interface Menu {
  categories: { items: { is_available: boolean; variants: { id: string }[] }[] }[];
}

/** Places a guest order of one available dish for a week ahead and returns its id. */
export function placeOrder(headers: Record<string, string> = {}): string {
  const dish = callPlatform<Menu>('GET', '/menu')
    .categories.flatMap(({ items }) => items)
    .find((item) => item.is_available);
  const day = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  const { slots } = callPlatform<{ slots: { starts_at: string }[] }>('GET', `/pickup-slots?date=${day}`);
  const order = { items: [{ variant_id: dish?.variants[0]?.id, qty: 1 }], pickup: slots.at(-1)?.starts_at, customer_name: 'Prueba' };
  return callPlatform<{ id: string }>('POST', '/orders', order, { 'Idempotency-Key': randomUUID(), ...headers }).id;
}
