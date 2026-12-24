import { describe, expect, it } from 'vitest';
import { closeBusinessDay } from '../scripts/close-business-day.ts';

type Call = { url: string; init: RequestInit };

function fakeFetch(answers: Response[]): { fetch: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fetchFn = (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return Promise.resolve(answers.shift() as Response);
  };
  return { fetch: fetchFn as typeof fetch, calls };
}

const options = {
  identityUrl: 'http://identity:3000',
  opsUrl: 'http://ops:3000',
  clientId: 'scheduler',
  clientSecret: 'secret',
};
const token = () => Response.json({ access_token: 'tok', expires_in: 300 });

describe('closeBusinessDay', () => {
  it('gets a jobs.run service token and posts the job to ops', async () => {
    const { fetch, calls } = fakeFetch([token(), Response.json({ run_key: '2026-11-19', status: 'done' })]);
    const result = await closeBusinessDay({ ...options, fetch });

    expect(result).toEqual({ status: 200, body: { run_key: '2026-11-19', status: 'done' } });
    expect(calls[0]?.url).toBe('http://identity:3000/internal/oauth/token');
    const form = new URLSearchParams(String(calls[0]?.init.body));
    expect(Object.fromEntries(form)).toEqual({
      grant_type: 'client_credentials',
      client_id: 'scheduler',
      client_secret: 'secret',
      scope: 'jobs.run',
    });
    expect(calls[1]?.url).toBe('http://ops:3000/internal/jobs/close-business-day');
    expect(calls[1]?.init.method).toBe('POST');
    expect(new Headers(calls[1]?.init.headers).get('authorization')).toBe('Bearer tok');
    expect(calls).toHaveLength(2);
  });

  it('fails when identity refuses the token', async () => {
    const { fetch } = fakeFetch([new Response('no', { status: 401 })]);
    await expect(closeBusinessDay({ ...options, fetch })).rejects.toThrow('identity token request failed: 401');
  });

  it('fails when ops does not close the day', async () => {
    const { fetch } = fakeFetch([token(), Response.json({ error: { code: 'job_running' } }, { status: 409 })]);
    await expect(closeBusinessDay({ ...options, fetch })).rejects.toThrow('close-business-day failed: 409');
  });
});
