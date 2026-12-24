import { existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const hooks = vi.hoisted(() => ({ beforeAll: vi.fn(), afterAll: vi.fn() }));
const resetShifts = vi.hoisted(() => vi.fn());
vi.mock('@playwright/test', () => ({ test: hooks, expect }));
vi.mock('../e2e/helpers/payments-db.ts', () => ({ resetShifts }));

const { closeContexts } = await import('../e2e/helpers/close-contexts.ts');
const { openConsole } = await import('../e2e/helpers/console.ts');
const { keepBarOpen } = await import('../e2e/helpers/open-all-day.ts');
const { lastFreePickup } = await import('../e2e/helpers/pickup.ts');
const { signInSharedCustomer } = await import('../e2e/helpers/shared-customer.ts');
const { ensureOpenShift } = await import('../e2e/helpers/shift.ts');

const SHARED = join(tmpdir(), 'bp-e2e-shared-customer.json');
const fetchMock = vi.fn();
const document = { cookie: '' };
/** A page whose scripts run here, with the document and the fetch of the test. */
const page = { goto: vi.fn(), evaluate: (run: (value: unknown) => unknown, value: unknown) => run(value) } as unknown as Page;
const answer = (status: number, body: unknown = {}) => ({ status, json: () => Promise.resolve(body) });
const calls = () => fetchMock.mock.calls.map(([url, init]) => `${(init as RequestInit | undefined)?.method ?? 'GET'} ${String(url)}`);

beforeEach(() => {
  document.cookie = '';
  fetchMock.mockReset().mockImplementation((url: string) => {
    if (url.endsWith('/csrf')) document.cookie = '__Host-bp_csrf=token';
    return Promise.resolve(answer(200));
  });
  resetShifts.mockReset();
  vi.stubGlobal('document', document);
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

it('closeContexts leaves only the context of the test open', async () => {
  const own = { close: vi.fn() };
  const other = { close: vi.fn() };
  const browser = { contexts: () => [own, other] } as unknown as Browser;
  await closeContexts({ browser, context: own as unknown as BrowserContext });
  expect(own.close).not.toHaveBeenCalled();
  expect(other.close).toHaveBeenCalledOnce();
});

it('openConsole waits for the live stream of the console, not for another socket', async () => {
  const waitForEvent = vi.fn().mockResolvedValue({});
  const waitForLoadState = vi.fn();
  await openConsole({ goto: vi.fn(), waitForEvent, waitForLoadState } as unknown as Page);
  const isStream = waitForEvent.mock.calls[0]?.[1] as (socket: { url: () => string }) => boolean;
  expect(isStream({ url: () => 'wss://bp.localhost/api/v1/console/stream' })).toBe(true);
  expect(isStream({ url: () => 'wss://bp.localhost/hmr' })).toBe(false);
  expect(waitForLoadState).toHaveBeenCalledWith('networkidle');
});

describe('keepBarOpen', () => {
  const close = vi.fn();
  const browser = { newContext: () => Promise.resolve({ newPage: () => Promise.resolve(page), close }) };

  it('opens the bar all day and puts the hours back after the tests', async () => {
    const monday = { weekday: 1, is_open: false, opens_at: null, closes_at: null };
    fetchMock.mockImplementation((url: string) => {
      if (url.endsWith('/csrf')) document.cookie = '__Host-bp_csrf=token';
      return Promise.resolve(answer(200, url.endsWith('/venue/hours') ? { weekly: [{ ...monday, past_midnight: false }] } : {}));
    });
    keepBarOpen();
    await hooks.beforeAll.mock.calls[0]?.[0]({ browser });
    expect(calls()).toEqual(['GET /api/v1/staff/auth/csrf', 'POST /api/v1/staff/auth/login', 'GET /api/v1/venue/hours', 'DELETE /api/v1/venue/pause', 'PUT /api/v1/venue/hours']);
    const opened = JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1].body)) as { days: { is_open: boolean }[] };
    expect(opened.days.map((day) => day.is_open)).toEqual(Array(7).fill(true));

    await hooks.afterAll.mock.calls[0]?.[0]({ browser });
    expect(JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1].body))).toEqual({ days: [monday] });
    expect(close).toHaveBeenCalledTimes(2);
  });

  it('fails when the owner cannot sign in, also when the answer is not JSON', async () => {
    fetchMock.mockResolvedValue({ status: 502, json: () => Promise.reject(new Error('html')) });
    keepBarOpen();
    await expect(hooks.beforeAll.mock.calls.at(-1)?.[0]({ browser })).rejects.toThrow('502');
  });
});

describe('lastFreePickup', () => {
  it('answers the last free slot of the first day that has one', async () => {
    const days = [[{ starts_at: 'today', remaining: 0 }], [{ starts_at: '20:00', remaining: 2 }, { starts_at: '20:15', remaining: 1 }, { starts_at: '20:30', remaining: 0 }]];
    const get = vi.fn(() => Promise.resolve({ body: { slots: days.shift() } }));
    expect(await lastFreePickup(get)).toBe('20:15');
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('answers nothing when nine days are full', async () => {
    const get = vi.fn((_path: string) => Promise.resolve({ body: { slots: [] } }));
    expect(await lastFreePickup(get)).toBeUndefined();
    expect(new Set(get.mock.calls.map(([path]) => path)).size).toBe(9);
  });
});

describe('ensureOpenShift', () => {
  const shifts = (current: unknown, opened: number) =>
    fetchMock.mockImplementation((url: string) => Promise.resolve(url.endsWith('/current') ? answer(200, current) : answer(url.endsWith('/shifts') ? opened : 200)));

  it('leaves an open shift as it is', async () => {
    shifts({ shift: { status: 'open' } }, 201);
    await ensureOpenShift(page);
    expect(resetShifts).not.toHaveBeenCalled();
  });

  it('clears a closed shift and opens one with 100 €', async () => {
    document.cookie = '__Host-bp_csrf=token';
    shifts({ shift: null }, 201);
    await ensureOpenShift(page);
    expect(resetShifts).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls.at(-1)?.[1]).toMatchObject({ method: 'POST', body: '{"float_cents":10000}', headers: { 'X-CSRF-Token': 'token' } });
  });

  it('fails with the status when the shift does not open', async () => {
    fetchMock.mockResolvedValue({ status: 500, json: () => Promise.reject(new Error('html')) });
    await expect(ensureOpenShift(page)).rejects.toThrow('could not open the shift: 500');
  });
});

describe('signInSharedCustomer', () => {
  beforeEach(() => rmSync(SHARED, { force: true }));
  afterEach(() => rmSync(SHARED, { force: true }));

  it('registers the customer once and signs in with it after that', async () => {
    const call = vi.fn((_method: string, path: string, _body?: object) => Promise.resolve({ status: path === '/auth/register' ? 201 : 200 }));
    await signInSharedCustomer(call);
    const { email } = JSON.parse(readFileSync(SHARED, 'utf8')) as { email: string };
    await signInSharedCustomer(call);
    expect(call.mock.calls.map(([, path]) => path)).toEqual(['/auth/register', '/auth/login']);
    expect(call.mock.calls[1]?.[2]).toMatchObject({ email });
  });

  it('registers again when the saved account is gone, and says why a sign-up failed', async () => {
    await signInSharedCustomer(() => Promise.resolve({ status: 201 }));
    const refuse = (_method: string, path: string) => Promise.resolve({ status: path === '/auth/login' ? 401 : 429, body: { code: 'rate_limited' } });
    await expect(signInSharedCustomer(refuse)).rejects.toThrow('customer sign-up answered 429 {"code":"rate_limited"}');
    expect(existsSync(SHARED)).toBe(true);
  });
});
