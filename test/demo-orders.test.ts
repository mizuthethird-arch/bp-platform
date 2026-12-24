import { describe, expect, it, vi } from 'vitest';
import { demoOrders, openDays, saveOrders, sellables } from '../scripts/demo-orders.ts';

const TODAY = '2026-12-24';
const menu = [
  { id: 'v1', name: 'Pulpo', price_cents: 1100, vat_rate_bp: 1000 },
  { id: 'v2', name: 'Flan', price_cents: 350, vat_rate_bp: 1000 },
  { id: 'v3', name: 'Vino', price_cents: 230, vat_rate_bp: 2100 },
];
const orders = demoOrders(TODAY, menu);
const minutesInMadrid = (time: Date) => {
  const [hour, minute] = time.toLocaleTimeString('sv-SE', { timeZone: 'Europe/Madrid' }).split(':').map(Number) as [number, number];
  return ((hour + 18) % 24) * 60 + minute;
};

describe('openDays', () => {
  it('has the seven days before today without the Monday', () => {
    expect(openDays(TODAY)).toEqual(['2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-22', '2026-12-23']);
  });
});

describe('demoOrders', () => {
  it('gives the same orders every time, each with its own id and number', () => {
    expect(demoOrders(TODAY, menu)).toEqual(orders);
    expect(new Set(orders.map(({ id }) => id)).size).toBe(orders.length);
    expect(new Set(orders.map((order) => order.businessDate + order.number)).size).toBe(orders.length);
    for (const { id } of orders) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('has more orders on Saturday than on any other day, in every channel and with some cancelled', () => {
    const count = (date: string) => orders.filter((order) => order.businessDate === date).length;
    expect(Math.max(...openDays(TODAY).map(count))).toBe(count('2026-12-19'));
    expect(new Set(orders.map(({ channel }) => channel))).toEqual(new Set(['app', 'bar', 'table', 'phone']));
    expect(new Set(orders.map(({ status }) => status))).toEqual(new Set(['collected', 'paid', 'cancelled']));
  });

  it.each([TODAY, '2026-07-10', '2026-10-27', '2026-03-31'])('places them while the bar is open, in the week before %s', (today) => {
    for (const { placedAt } of demoOrders(today, menu)) {
      const minutes = minutesInMadrid(placedAt);
      const isLunch = minutes >= 4 * 60 && minutes < 7 * 60 + 40;
      const isDinner = minutes >= 12 * 60 + 30 && minutes < 20 * 60;
      expect(isLunch || isDinner, placedAt.toISOString()).toBe(true);
    }
  });

  it('adds up the total and names every customer as demo', () => {
    for (const order of orders) {
      expect(order.totalCents).toBe(order.lines.reduce((sum, line) => sum + line.price_cents * line.qty, 0));
      expect(order.customer ?? '(demo)').toContain('(demo)');
      expect(new Set(order.lines.map((line) => line.variantId)).size).toBe(order.lines.length);
    }
  });

  it('ends every history in the status of the order, in order of time', () => {
    for (const { events, status } of orders) {
      expect(events.at(-1)?.to).toBe(status);
      const times = events.map(({ at }) => at.getTime());
      expect(times).toEqual([...times].sort((a, b) => a - b));
    }
  });
});

describe('saveOrders', () => {
  it('writes each order with its lines and its history', async () => {
    const query = vi.fn().mockResolvedValue({ affectedRows: 1 });
    const some = [orders.find(({ status }) => status === 'collected')!, orders.find(({ status }) => status === 'cancelled')!];
    expect(await saveOrders(query, some)).toBe(2);
    expect(query).toHaveBeenCalledTimes(6);
    const [collected, cancelled] = [query.mock.calls[0]![1], query.mock.calls[3]![1]];
    expect(collected).toContain('paid');
    expect(collected).toHaveLength(18);
    expect(cancelled).toEqual(expect.arrayContaining(['El cliente no puede venir', 'unpaid', 0]));
    expect(query.mock.calls[2]![1][0][0].slice(1, 5)).toEqual(['created', null, 'new', 'customer']);
  });

  it('leaves an order that is already there as it is', async () => {
    const query = vi.fn().mockResolvedValue({ affectedRows: 0 });
    expect(await saveOrders(query, orders.slice(0, 3))).toBe(0);
    expect(query).toHaveBeenCalledTimes(3);
  });
});

describe('sellables', () => {
  it('names a size only when the dish has more than one', () => {
    const size = (id: string, name: string) => ({ id, name, price_cents: 1100, vat_rate_bp: 1000 });
    const items = [{ name: 'Pulpo', variants: [size('v1', 'Media'), size('v2', 'Entera')] }, { name: 'Flan', variants: [size('v3', 'Única')] }];
    expect(sellables({ categories: [{ items }] }).map(({ name }) => name)).toEqual(['Pulpo · Media', 'Pulpo · Entera', 'Flan']);
  });
});
