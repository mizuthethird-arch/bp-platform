const base = () => process.env.CLICKHOUSE_URL ?? 'http://127.0.0.1:8123';

const VENUE = '11111111-1111-1111-1111-111111111111';
const VERSION = '2026-01-01 00:00:00.000';

async function insert(table: string, row: object): Promise<void> {
  const query = encodeURIComponent(`INSERT INTO analytics.${table} FORMAT JSONEachRow`);
  const response = await fetch(`${base()}/?query=${query}`, {
    method: 'POST',
    headers: { 'X-ClickHouse-User': 'reports', 'X-ClickHouse-Key': 'reports' },
    body: JSON.stringify(row),
  });
  if (!response.ok) throw new Error(`ClickHouse answered ${response.status}`);
}

/** Stores a collected order of a past day, which no test can place through the API. */
export async function addPastSale(sale: { orderId: string; day: string; variantId: string; name: string; qty: number }): Promise<void> {
  const shared = { venue_id: VENUE, order_id: sale.orderId, business_date: sale.day, version: VERSION };
  await insert('order_facts', { ...shared, channel: 'counter', status: 'collected', total_cents: 0, paid_cents: 0 });
  await insert('order_lines', { ...shared, variant_id: sale.variantId, name: sale.name, qty: sale.qty });
}
