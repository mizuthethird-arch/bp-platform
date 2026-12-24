import { createHash } from 'node:crypto';

const VENUE = '11111111-1111-1111-1111-111111111111';
const DAY_MS = 24 * 60 * 60 * 1000;
const MONDAY = 1;
const ORDERS_BY_WEEKDAY: Record<number, number> = { 0: 24, 2: 12, 3: 14, 4: 18, 5: 26, 6: 30 };
const CUSTOMERS = ['Antía', 'Brais', 'Carme', 'Diego', 'Elena', 'Fran', 'Iria', 'Manuel', 'Noa', 'Pablo', 'Sabela', 'Xoán'];
const CHANNELS = ['app', 'app', 'app', 'app', 'app', 'app', 'bar', 'bar', 'table', 'phone'];

export type Sellable = { id: string; name: string; price_cents: number; vat_rate_bp: number };
export type DemoOrder = {
  id: string;
  number: string;
  businessDate: string;
  channel: string;
  status: string;
  customer: string | null;
  totalCents: number;
  placedAt: Date;
  pickupAt: Date | null;
  readyAt: Date | null;
  collectedAt: Date | null;
  cancelledAt: Date | null;
  paidAt: Date | null;
  lines: (Sellable & { id: string; variantId: string; qty: number })[];
  events: { from: string | null; to: string; actor: string; at: Date }[];
};
type Query = (sql: string, values: unknown[]) => Promise<unknown>;

const hash = (key: string): string => createHash('sha256').update(key).digest('hex');
const idOf = (key: string): string => hash(key).replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*$/, '$1-$2-4$3-8$4-$5');
const pick = (key: string, count: number): number => parseInt(hash(key).slice(0, 8), 16) % count;
const later = (time: Date, minutes: number): Date => new Date(time.getTime() + minutes * 60_000);

/** The moment when the clock of Madrid shows those minutes after midnight of the date. */
function madrid(date: string, minutes: number): Date {
  const utc = new Date(Date.parse(`${date}T00:00:00Z`) + minutes * 60_000);
  const shown = new Date(`${utc.toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).replace(' ', 'T')}Z`);
  return new Date(2 * utc.getTime() - shown.getTime());
}

/** The dates of the last seven days that the bar opened. It closes on Mondays. */
export function openDays(today: string): string[] {
  const days = [7, 6, 5, 4, 3, 2, 1].map((ago) => new Date(Date.parse(today) - ago * DAY_MS));
  return days.filter((day) => day.getUTCDay() !== MONDAY).map((day) => day.toISOString().slice(0, 10));
}

function linesOf(key: string, menu: Sellable[]): DemoOrder['lines'] {
  const lines = new Map<string, DemoOrder['lines'][number]>();
  for (let index = 0; index <= pick(`${key}:size`, 4); index += 1) {
    const dish = menu[pick(`${key}:dish${index}`, menu.length)] as Sellable;
    lines.set(dish.id, { ...dish, id: idOf(`${key}:line${index}`), variantId: dish.id, qty: 1 + pick(`${key}:qty${index}`, 2) });
  }
  return [...lines.values()];
}

function demoOrder(date: string, index: number, menu: Sellable[]): DemoOrder {
  const key = `demo:${date}:${index}`;
  const channel = CHANNELS[pick(`${key}:channel`, CHANNELS.length)] as string;
  const isLunch = pick(`${key}:shift`, 3) === 0;
  const placedAt = madrid(date, isLunch ? 600 + pick(`${key}:minute`, 200) : 1110 + pick(`${key}:minute`, 400));
  const lines = linesOf(key, menu);
  const order = {
    id: idOf(key),
    number: `D-${index + 1}`,
    businessDate: date,
    channel,
    customer: channel === 'app' || channel === 'phone' ? `${CUSTOMERS[pick(`${key}:name`, CUSTOMERS.length)]} (demo)` : null,
    totalCents: lines.reduce((sum, line) => sum + line.price_cents * line.qty, 0),
    placedAt,
    pickupAt: null,
    readyAt: null,
    collectedAt: null,
    cancelledAt: null,
    paidAt: null,
    lines,
  };
  if (channel !== 'app') {
    const paidAt = later(placedAt, 30 + pick(`${key}:stay`, 45));
    const events = [{ from: null, to: 'open', actor: 'staff', at: placedAt }, { from: 'open', to: 'paid', actor: 'system', at: paidAt }];
    return { ...order, status: 'paid', paidAt, events };
  }
  const created = { from: null, to: 'new', actor: 'customer', at: placedAt };
  const pickupAt = later(placedAt, 25);
  if (pick(`${key}:cancelled`, 15) === 0) {
    const cancelledAt = later(placedAt, 3);
    return { ...order, status: 'cancelled', pickupAt, cancelledAt, events: [created, { from: 'new', to: 'cancelled', actor: 'staff', at: cancelledAt }] };
  }
  const readyAt = later(placedAt, 14 + pick(`${key}:kitchen`, 14));
  const collectedAt = later(readyAt, 2 + pick(`${key}:wait`, 10));
  const events = [
    created,
    { from: 'new', to: 'preparing', actor: 'staff', at: later(placedAt, 2) },
    { from: 'preparing', to: 'ready', actor: 'staff', at: readyAt },
    { from: 'ready', to: 'collected', actor: 'staff', at: collectedAt },
  ];
  return { ...order, status: 'collected', pickupAt, readyAt, collectedAt, paidAt: collectedAt, events };
}

/** The orders of the last week. The same week and menu always give the same orders. */
export const demoOrders = (today: string, menu: Sellable[]): DemoOrder[] =>
  openDays(today).flatMap((date) => {
    const count = ORDERS_BY_WEEKDAY[new Date(date).getUTCDay()] as number;
    return Array.from({ length: count }, (_, index) => demoOrder(date, index, menu));
  });

/** Every size of every dish of the public menu, named as an order names it. */
export const sellables = (menu: { categories: { items: { name: string; variants: Sellable[] }[] }[] }): Sellable[] =>
  menu.categories.flatMap(({ items }) => items.flatMap(({ name, variants }) => variants.map((variant) => ({ ...variant, name: variants.length > 1 ? `${name} · ${variant.name}` : name }))));

const sqlTime = (time: Date | null): string | null => time && time.toISOString().slice(0, 23).replace('T', ' ');

/** Writes the orders that are not there yet and answers how many it wrote. */
export async function saveOrders(query: Query, orders: DemoOrder[]): Promise<number> {
  let saved = 0;
  for (const order of orders) {
    const paidCents = order.paidAt ? order.totalCents : 0;
    const result = (await query(
      `INSERT IGNORE INTO orders (id, venue_id, number, business_date, channel, status, customer_name, pickup_at, is_asap, subtotal_cents, total_cents,
         placed_at, ready_at, collected_at, cancelled_at, cancel_reason, paid_cents, payment_status, paid_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        order.id, VENUE, order.number, order.businessDate, order.channel, order.status, order.customer, sqlTime(order.pickupAt),
        order.totalCents, order.totalCents, sqlTime(order.placedAt), sqlTime(order.readyAt), sqlTime(order.collectedAt),
        sqlTime(order.cancelledAt), order.cancelledAt && 'El cliente no puede venir', paidCents, order.paidAt ? 'paid' : 'unpaid', sqlTime(order.paidAt),
      ],
    )) as { affectedRows: number };
    if (result.affectedRows === 0) continue;
    saved += 1;
    await query('INSERT INTO order_items (id, order_id, variant_id, name, price_cents, qty, vat_rate_bp) VALUES ?', [
      order.lines.map((line) => [line.id, order.id, line.variantId, line.name, line.price_cents, line.qty, line.vat_rate_bp]),
    ]);
    await query('INSERT INTO order_events (order_id, type, from_status, to_status, actor_kind, created_at) VALUES ?', [
      order.events.map(({ from, to, actor, at }) => [order.id, from === null ? 'created' : 'status_changed', from, to, actor, sqlTime(at)]),
    ]);
  }
  return saved;
}
