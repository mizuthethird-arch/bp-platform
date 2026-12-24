import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { firstDish, simulateOrder, simulateWhatsapp } from '../scripts/simulate.ts';

const GATEWAY = 'http://gateway:3000';
const DISH = { id: 'variant-1', name: 'Pulpo' };
const fetcher = vi.fn();
vi.stubGlobal('fetch', fetcher);
afterEach(() => fetcher.mockReset());

const hmac = (secret: string, text: string) => createHmac('sha256', secret).update(text).digest('hex');
const sent = () => {
  const [url, init] = fetcher.mock.calls[0] as [string, { headers: Record<string, string>; body: string }];
  return { url, ...init };
};

describe('simulateOrder', () => {
  it.each([
    ['glovo', 'x-glovo-signature'],
    ['uber_eats', 'x-uber-signature'],
    ['just_eat', 'x-jet-signature'],
  ])('signs an order of %s with its time', async (provider, header) => {
    fetcher.mockResolvedValue({ status: 200 });
    const { id, status } = await simulateOrder(GATEWAY, provider, 'praza-1', 'key-of-the-channel', DISH);
    expect(status).toBe(200);
    const { url, headers, body } = sent();
    expect(url).toBe(`${GATEWAY}/api/v1/webhooks/aggregators/${provider}`);
    for (const text of [id, 'praza-1', DISH.id]) expect(body).toContain(text);
    const time = /^t=(\d+),/.exec(headers[header] ?? '')?.[1];
    expect(headers[header]).toBe(`t=${time},v1=${hmac('key-of-the-channel', `${time}.${body}`)}`);
  });

  it('names the platforms when it does not know one', async () => {
    await expect(simulateOrder(GATEWAY, 'fax', 's', 'k', DISH)).rejects.toThrow('glovo, uber_eats, just_eat');
  });
});

describe('simulateWhatsapp', () => {
  it('signs the message with the secret of the app', async () => {
    fetcher.mockResolvedValue({ status: 200 });
    expect(await simulateWhatsapp(GATEWAY, 'app-secret', '34600111222', 'Ola')).toBe(200);
    const { headers, body } = sent();
    expect(headers['x-hub-signature-256']).toBe(`sha256=${hmac('app-secret', body)}`);
    expect(JSON.parse(body).entry[0].changes[0].value.messages[0]).toMatchObject({ from: '34600111222', text: { body: 'Ola' } });
  });
});

describe('firstDish', () => {
  const menu = (...items: object[]) => fetcher.mockResolvedValue({ json: async () => ({ categories: [{ items }] }) });

  it('takes the first dish on sale', async () => {
    menu({ name: 'Caldo', is_available: false, variants: [{ id: 'v0' }] }, { name: 'Pulpo', is_available: true, variants: [{ id: 'v1' }] });
    expect(await firstDish(GATEWAY)).toEqual({ id: 'v1', name: 'Pulpo' });
  });

  it('fails when nothing is on sale', async () => {
    menu({ name: 'Caldo', is_available: true, variants: [] });
    await expect(firstDish(GATEWAY)).rejects.toThrow('no dish on sale');
  });
});
