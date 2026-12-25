import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runAndReport } from '../scripts/call-job.ts';

type Call = { url: string; init: RequestInit };

function fakeFetch(answers: (Response | Error)[]): { fetch: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fetchFn = (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const answer = answers.shift() ?? new Error('one call too many');
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  };
  return { fetch: fetchFn as typeof fetch, calls };
}

const STARTED = '2026-11-20T03:15:00.000Z';
const FINISHED = '2026-11-20T03:15:09.000Z';
const REPORT_URL = 'http://ops:3000/internal/job-runs';

const token = (value = 'tok') => Response.json({ access_token: value, expires_in: 300 });
const done = () => Response.json({ rows: 3 });
const failed = () => new Response('boom', { status: 500 });
const saved = () => new Response(null, { status: 204 });
const refused = () => new Response('no', { status: 403 });

const run = (fetchFn: typeof fetch) => {
  const times = [STARTED, FINISHED];
  return runAndReport('forecast', {
    identityUrl: 'http://identity:3000',
    serviceUrl: 'http://intel:3000',
    opsUrl: 'http://ops:3000',
    clientId: 'scheduler',
    clientSecret: 'secret',
    fetch: fetchFn,
    now: () => new Date(times.shift() ?? FINISHED),
  });
};
const reportOf = (call?: Call) => JSON.parse(String(call?.init.body)) as object;

const logged = vi.fn();
beforeEach(() => {
  logged.mockReset();
  vi.spyOn(console, 'error').mockImplementation(logged);
});
afterEach(() => vi.restoreAllMocks());

describe('runAndReport', () => {
  it('runs the job, then reports it to ops with its own jobs.run token', async () => {
    const { fetch, calls } = fakeFetch([token('first'), done(), token('second'), saved()]);
    expect(await run(fetch)).toEqual({ status: 200, body: { rows: 3 } });

    expect(calls.map(({ url }) => url)).toEqual([
      'http://identity:3000/internal/oauth/token',
      'http://intel:3000/internal/jobs/forecast',
      'http://identity:3000/internal/oauth/token',
      REPORT_URL,
    ]);
    expect(new URLSearchParams(String(calls[2]?.init.body)).get('scope')).toBe('jobs.run');
    const headers = new Headers(calls[3]?.init.headers);
    expect(calls[3]?.init.method).toBe('POST');
    expect(headers.get('authorization')).toBe('Bearer second');
    expect(headers.get('content-type')).toBe('application/json');
    expect(reportOf(calls[3])).toEqual({ name: 'forecast', status: 'done', started_at: STARTED, finished_at: FINISHED });
    expect(logged).not.toHaveBeenCalled();
  });

  it('reports a failed job without its error, and fails with that error', async () => {
    const { fetch, calls } = fakeFetch([token(), failed(), token(), saved()]);
    await expect(run(fetch)).rejects.toThrow('forecast failed: 500');
    expect(calls[3]?.url).toBe(REPORT_URL);
    expect(reportOf(calls[3])).toEqual({ name: 'forecast', status: 'failed', started_at: STARTED, finished_at: FINISHED });
  });

  it('reports a job that could not start because identity refused its token', async () => {
    const { fetch, calls } = fakeFetch([refused(), token(), saved()]);
    await expect(run(fetch)).rejects.toThrow('identity token request failed: 403');
    expect(reportOf(calls[2])).toMatchObject({ status: 'failed' });
  });

  it.each([
    ['ops refuses the report', [token(), refused()]],
    ['ops does not answer', [token(), new Error('no network')]],
    ['identity refuses the second token', [refused()]],
    ['identity does not answer', [new Error('no network')]],
  ])('logs it once and keeps the outcome of the job when %s', async (_name, answers) => {
    const good = fakeFetch([token(), done(), ...answers.map((answer) => (answer instanceof Error ? answer : answer.clone()))]);
    expect(await run(good.fetch)).toEqual({ status: 200, body: { rows: 3 } });
    expect(logged).toHaveBeenCalledOnce();

    const bad = fakeFetch([token(), failed(), ...answers]);
    await expect(run(bad.fetch)).rejects.toThrow('forecast failed: 500');
    expect(logged).toHaveBeenCalledTimes(2);
  });

  it('logs no token and no secret', async () => {
    await run(fakeFetch([token('tok-1'), done(), token('tok-2'), refused()]).fetch);
    expect(logged).toHaveBeenCalledOnce();
    expect(logged.mock.calls.flat().map(String).join(' ')).not.toMatch(/tok-|secret/);
  });

  it('uses the clock and the fetch of the machine when none is given', async () => {
    const { fetch, calls } = fakeFetch([token(), done(), token(), saved()]);
    vi.stubGlobal('fetch', fetch);
    try {
      const urls = { identityUrl: 'http://identity:3000', serviceUrl: 'http://intel:3000', opsUrl: 'http://ops:3000' };
      const before = Date.now();
      await runAndReport('forecast', { ...urls, clientId: 'scheduler', clientSecret: 'secret' });
      const { started_at, finished_at } = reportOf(calls[3]) as { started_at: string; finished_at: string };
      expect(Date.parse(started_at)).toBeGreaterThanOrEqual(before);
      expect(Date.parse(finished_at)).toBeGreaterThanOrEqual(Date.parse(started_at));
      expect(Date.parse(finished_at)).toBeLessThanOrEqual(Date.now());
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
