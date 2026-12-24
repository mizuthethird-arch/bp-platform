import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runJob } from '../e2e/helpers/jobs.ts';
import { createSinkSubscription } from '../e2e/helpers/push-sink.ts';
import { watchEvents } from '../e2e/helpers/rabbit.ts';
import { addPastSale } from '../e2e/helpers/sales.ts';

const home = process.cwd();
const fetchMock = vi.fn();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const secret = join(mkdtempSync(join(tmpdir(), 'e2e-services-')), 'client_secret');
writeFileSync(secret, 'shh\n');

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.resetModules();
});
afterEach(() => {
  process.chdir(home);
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('watchEvents', () => {
  it('binds a queue that expires to the event and reads what it got', async () => {
    const event = { id: 'e1', type: 'order.created' };
    fetchMock.mockImplementation((url: string) => Promise.resolve(url.endsWith('/get') ? json([{ payload: JSON.stringify(event) }]) : new Response(null, { status: 201 })));
    const read = await watchEvents('order.created');
    expect(await read()).toEqual([event]);
    const [queue, binding] = fetchMock.mock.calls.map(([, init]) => JSON.parse(String((init as RequestInit).body)) as object);
    expect(queue).toMatchObject({ arguments: { 'x-expires': 600_000 } });
    expect(binding).toEqual({ routing_key: 'order.created' });
  });
});

it('createSinkSubscription answers the new subscription', async () => {
  fetchMock.mockResolvedValue(json({ id: 's1' }));
  expect(await createSinkSubscription()).toEqual({ id: 's1' });
  expect(fetchMock).toHaveBeenCalledWith('http://127.0.0.1:4030/subscriptions', { method: 'POST' });
});

describe('addPastSale', () => {
  const sale = { orderId: 'o1', day: '2026-01-02', variantId: 'v1', name: 'Pulpo', qty: 2 };

  it('stores the order and its line', async () => {
    vi.stubEnv('CLICKHOUSE_URL', 'http://clickhouse:8123');
    fetchMock.mockImplementation(() => Promise.resolve(new Response('')));
    await addPastSale(sale);
    expect(fetchMock.mock.calls.map(([url]) => decodeURIComponent(String(url)))).toEqual([
      'http://clickhouse:8123/?query=INSERT INTO analytics.order_facts FORMAT JSONEachRow',
      'http://clickhouse:8123/?query=INSERT INTO analytics.order_lines FORMAT JSONEachRow',
    ]);
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1].body))).toMatchObject({ order_id: 'o1', name: 'Pulpo', qty: 2 });
  });

  it('fails with the status of ClickHouse', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 500 }));
    await expect(addPastSale(sale)).rejects.toThrow('ClickHouse answered 500');
  });
});

describe('the nightly jobs', () => {
  const answerJobs = () => fetchMock.mockImplementation((url: string) => Promise.resolve(json(url.endsWith('/token') ? { access_token: 't' } : { deleted: 3 })));
  const urls = () => fetchMock.mock.calls.map(([url]) => String(url));

  it('runJob runs one with the secret of the scheduler', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'e2e-jobs-'));
    mkdirSync(join(folder, 'secrets'));
    writeFileSync(join(folder, 'secrets', 'service_client_secret_scheduler.txt'), 'shh\n');
    process.chdir(folder);
    answerJobs();
    expect(await runJob('intel', 'forecast')).toEqual({ deleted: 3 });
    expect(urls()).toEqual(['http://identity:3000/internal/oauth/token', 'http://intel:3000/internal/jobs/forecast']);
    expect(String(fetchMock.mock.calls[0]?.[1].body)).toContain('client_secret=shh');
  });

  it.each([
    ['run-job', '../scripts/run-job.ts', ['intel', 'forecast'], '"job":"forecast"'],
    ['run-cleanup-unconfirmed-photos', '../scripts/run-cleanup-unconfirmed-photos.ts', [], '"job":"cleanup-unconfirmed-photos"'],
  ])('%s logs its result, with the addresses of the variables or the usual ones', async (_name, file, args, logged) => {
    const log = vi.spyOn(console, 'log').mockReturnValue();
    vi.stubEnv('CLIENT_SECRET_FILE', secret);
    process.argv = ['node', file, ...args];
    answerJobs();
    await import(file);
    expect(log.mock.calls[0]?.[0]).toContain(logged);
    expect(urls()[0]).toBe('http://identity:3000/internal/oauth/token');

    vi.resetModules();
    for (const [key, value] of [['IDENTITY_URL', 'http://other'], ['CATALOG_URL', 'http://photos'], ['CLIENT_ID', 'cron']] as const) vi.stubEnv(key, value);
    fetchMock.mockClear();
    await import(file);
    expect(urls()[0]).toBe('http://other/internal/oauth/token');
    expect(String(fetchMock.mock.calls[0]?.[1].body)).toContain('client_id=cron');
  });

  it('run-job needs a service and a job', async () => {
    process.argv = ['node', 'run-job.ts', 'intel'];
    await expect(import('../scripts/run-job.ts')).rejects.toThrow('usage: run-job.ts <service> <job>');
  });

  it('reads the Docker secret when no file is given', async () => {
    process.argv = ['node', 'run-job.ts', 'intel', 'forecast'];
    vi.stubEnv('CLIENT_SECRET_FILE', undefined);
    await expect(import('../scripts/run-job.ts')).rejects.toThrow('client_secret');
    await expect(import('../scripts/run-cleanup-unconfirmed-photos.ts')).rejects.toThrow('client_secret');
  });
});
