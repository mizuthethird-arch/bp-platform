import { describe, expect, it } from 'vitest';
import { cleanupUnconfirmedPhotos } from '../scripts/cleanup-unconfirmed-photos.ts';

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
  catalogUrl: 'http://catalog:3000',
  clientId: 'scheduler',
  clientSecret: 'secret',
};
const token = () => Response.json({ access_token: 'tok', expires_in: 300 });

describe('cleanupUnconfirmedPhotos', () => {
  it('gets a jobs.run service token and posts the job to catalog', async () => {
    const { fetch, calls } = fakeFetch([token(), Response.json({ deleted: 2 })]);
    const result = await cleanupUnconfirmedPhotos({ ...options, fetch });

    expect(result).toEqual({ status: 200, body: { deleted: 2 } });
    expect(calls[0]?.url).toBe('http://identity:3000/internal/oauth/token');
    const form = new URLSearchParams(String(calls[0]?.init.body));
    expect(Object.fromEntries(form)).toEqual({
      grant_type: 'client_credentials',
      client_id: 'scheduler',
      client_secret: 'secret',
      scope: 'jobs.run',
    });
    expect(calls[1]?.url).toBe('http://catalog:3000/internal/jobs/cleanup-unconfirmed-photos');
    expect(calls[1]?.init.method).toBe('POST');
    expect(new Headers(calls[1]?.init.headers).get('authorization')).toBe('Bearer tok');
  });

  it('fails when identity refuses the token', async () => {
    const { fetch } = fakeFetch([new Response('no', { status: 401 })]);
    await expect(cleanupUnconfirmedPhotos({ ...options, fetch })).rejects.toThrow('identity token request failed: 401');
  });

  it('fails when catalog does not run', async () => {
    const { fetch } = fakeFetch([token(), Response.json({ error: { code: 'job_running' } }, { status: 409 })]);
    await expect(cleanupUnconfirmedPhotos({ ...options, fetch })).rejects.toThrow('cleanup-unconfirmed-photos failed: 409');
  });
});
