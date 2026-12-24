import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { callJson } from '../e2e/helpers/http.ts';
import { availableVariant, freePlaces, placeOrder } from './orders.ts';

const GRAFANA = 'http://127.0.0.1:3001/api';
const RABBIT = 'http://127.0.0.1:15672/api';
const TWO_MINUTES = 120_000;
const headers = { 'Content-Type': 'application/json', Authorization: `Basic ${Buffer.from('guest:guest').toString('base64')}` };

interface Alert {
  state: string;
  labels: Record<string, string>;
}
interface Trace {
  batches: { resource: { attributes: { key: string; value: { stringValue?: string } }[] } }[];
}

const compose = (...args: string[]) => execFileSync('docker', ['compose', '--profile', 'core', '--profile', 'full', ...args], { stdio: 'ignore' });
const proxy = (source: string, path: string) => `${GRAFANA}/datasources/proxy/uid/${source}${path}`;
const seriesOf = async (query: string) =>
  (await callJson<{ data: { result: object[] } }>(proxy('prometheus', `/api/v1/query?query=${encodeURIComponent(query)}`))).data.result;
const isFiring = async (name: string, label: string, value: string) =>
  (await callJson<{ data: { alerts: Alert[] } }>(`${GRAFANA}/prometheus/grafana/api/v1/alerts`)).data.alerts.some(
    ({ state, labels }) => state === 'Alerting' && labels.alertname === name && labels[label] === value,
  );

/** Asks every 5 seconds until the answer is true, and logs how long it took. */
async function soon(what: string, check: () => Promise<boolean>, limitMs = TWO_MINUTES): Promise<void> {
  const start = Date.now();
  while (!(await check())) {
    if (Date.now() - start > limitMs) throw new Error(`${what}: not within ${limitMs / 1000} s`);
    await new Promise((resolve) => setTimeout(resolve, 5_000));
  }
  console.log(`${what}: ${Math.round((Date.now() - start) / 1000)} s`);
}

describe('alerts of Grafana', () => {
  it('fires within 2 minutes when a service stops, and clears when it is back', async () => {
    const url = 'http://content:3000/readyz';
    await soon('content answers', async () => (await seriesOf(`httpcheck_status{http_status_class="2xx",http_url="${url}"} == 1`)).length > 0);
    compose('stop', 'content');
    try {
      await soon('"Service down" fires', () => isFiring('Service down', 'http_url', url));
    } finally {
      compose('start', 'content');
    }
    await soon('"Service down" clears', async () => !(await isFiring('Service down', 'http_url', url)));
  }, 400_000);

  it('fires within 2 minutes when a message reaches a DLQ', async () => {
    const queue = 'customers.events.dlq';
    const get = () =>
      callJson<object[]>(`${RABBIT}/queues/bp/${queue}/get`, { method: 'POST', headers, body: JSON.stringify({ count: 1, ackmode: 'ack_requeue_false', encoding: 'auto' }) });
    expect((await callJson<{ messages: number }>(`${RABBIT}/queues/bp/${queue}`, { headers })).messages).toBe(0);
    await callJson(`${RABBIT}/exchanges/bp/amq.default/publish`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ routing_key: queue, payload: '{}', payload_encoding: 'string', properties: {} }),
    });
    try {
      await soon('"Message in a DLQ" fires', () => isFiring('Message in a DLQ', 'queue', queue));
    } finally {
      expect(await get()).toHaveLength(1);
    }
  }, 200_000);

  it('measures the outbox of the 19 services that publish events', async () => {
    await soon('outbox lag of 19 services', async () => (await seriesOf('bp_outbox_lag_seconds')).length === 19);
  }, 200_000);
});

describe('one order by its trace', () => {
  it('goes from the X-Request-Id to the trace of the gateway, ordering and a consumer', async () => {
    const requestId = randomUUID();
    const pickup = (await freePlaces()).at(-1) ?? '';
    await placeOrder({ variant: await availableVariant(), pickup, name: 'Traza' }, { 'X-Request-Id': requestId });

    let traceId = '';
    await soon('the log line of the order', async () => {
      const query = encodeURIComponent(`{service_name="bp-ordering"} | req_id = "${requestId}"`);
      const lines = await callJson<{ data: { result: { stream: { trace_id?: string } }[] } }>(proxy('loki', `/loki/api/v1/query_range?query=${query}`));
      traceId = lines.data.result.find(({ stream }) => stream.trace_id)?.stream.trace_id ?? '';
      return traceId !== '';
    });
    await soon('the trace of the order', async () => {
      const response = await fetch(proxy('tempo', `/api/traces/${traceId}`), { headers: { Accept: 'application/json' } });
      if (!response.ok) return false;
      const { batches } = (await response.json()) as Trace;
      const services = batches.flatMap(({ resource }) => resource.attributes.filter(({ key }) => key === 'service.name').map(({ value }) => value.stringValue));
      return ['bp-gateway', 'bp-ordering', 'bp-reports'].every((name) => services.includes(name));
    });
  }, 300_000);
});
