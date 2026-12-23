import { createHmac, randomUUID } from 'node:crypto';

export type Dish = { id: string; name: string };
type Order = { header: string; body: (id: string, store: string, dish: Dish) => object };

const ORDERS: Record<string, Order> = {
  glovo: {
    header: 'x-glovo-signature',
    body: (id, store, dish) => ({
      order_id: id,
      store_id: store,
      customer: { name: 'Cliente Glovo' },
      products: [{ id: dish.id, name: dish.name, quantity: 1, price: 1250 }],
    }),
  },
  uber_eats: {
    header: 'x-uber-signature',
    body: (id, store, dish) => ({
      id,
      store: { id: store },
      eater: { first_name: 'Cliente Uber' },
      cart: { items: [{ id: dish.id, title: dish.name, quantity: 1, price: { unit_price: { amount: 1250 } } }] },
    }),
  },
  just_eat: {
    header: 'x-jet-signature',
    body: (id, store, dish) => ({
      orderId: id,
      restaurantId: store,
      customer: { name: 'Cliente Just Eat' },
      items: [{ reference: dish.id, name: dish.name, quantity: 1, unitPrice: 12.5 }],
    }),
  },
};

const hmac = (secret: string, text: string) => createHmac('sha256', secret).update(text).digest('hex');

async function post(url: string, body: string, headers: Record<string, string>): Promise<number> {
  const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body });
  return response.status;
}

/** The first dish of the menu that is sold now. */
export async function firstDish(gateway: string): Promise<Dish> {
  const menu = (await (await fetch(`${gateway}/api/v1/menu`)).json()) as {
    categories: { items: { name: string; is_available: boolean; variants: { id: string }[] }[] }[];
  };
  const dish = menu.categories.flatMap(({ items }) => items).find((item) => item.is_available && item.variants[0]);
  if (!dish?.variants[0]) throw new Error('The menu has no dish on sale');
  return { id: dish.variants[0].id, name: dish.name };
}

/** Sends an order as a delivery platform does, signed with the key typed in Canales. */
export async function simulateOrder(gateway: string, provider: string, store: string, key: string, dish: Dish) {
  const order = ORDERS[provider];
  if (!order) throw new Error(`unknown platform ${provider}; available: ${Object.keys(ORDERS).join(', ')}`);
  const id = `SIM-${randomUUID().slice(0, 8)}`;
  const body = JSON.stringify(order.body(id, store, dish));
  const time = Math.floor(Date.now() / 1000);
  const signature = `t=${time},v1=${hmac(key, `${time}.${body}`)}`;
  return { id, status: await post(`${gateway}/api/v1/webhooks/aggregators/${provider}`, body, { [order.header]: signature }) };
}

/** Sends a WhatsApp message to the bar from a phone with its country code, such as 34600111222. */
export function simulateWhatsapp(gateway: string, secret: string, phone: string, text: string): Promise<number> {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const message = { id: `wamid.${randomUUID()}`, from: phone, timestamp, type: 'text', text: { body: text } };
  const body = JSON.stringify({ entry: [{ changes: [{ value: { messages: [message] } }] }] });
  return post(`${gateway}/api/v1/webhooks/whatsapp`, body, { 'x-hub-signature-256': `sha256=${hmac(secret, body)}` });
}
