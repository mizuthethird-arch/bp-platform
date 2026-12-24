import { describe, expect, it, vi } from 'vitest';
import { verifyChain } from '../scripts/verify-chain.ts';

const options = { identityUrl: 'http://identity', fiscalUrl: 'http://fiscal', clientId: 'scheduler', clientSecret: 's' };
const json = (body: unknown, status = 200) => Promise.resolve(Response.json(body, { status }));

describe('verifyChain', () => {
  it('asks fiscal with a token that only has fiscal.verify', async () => {
    const call = vi.fn((url: string | URL | Request, _init?: RequestInit) =>
      String(url).includes('/oauth/') ? json({ access_token: 'tok' }) : json({ valid: true, record_count: 3, broken_at: null }),
    );
    expect(await verifyChain({ ...options, fetch: call as typeof fetch })).toEqual({ valid: true, record_count: 3, broken_at: null });
    expect(String(call.mock.calls[0]?.[1]?.body)).toContain('scope=fiscal.verify');
    expect(call.mock.calls[1]?.[0]).toBe('http://fiscal/internal/chain/verify');
    expect(call.mock.calls[1]?.[1]?.headers).toEqual({ authorization: 'Bearer tok' });
  });

  it('uses the fetch of Node when it gets none', async () => {
    const call = vi.fn((url: string) => (url.includes('/oauth/') ? json({ access_token: 'tok' }) : json({ valid: true, record_count: 0, broken_at: null })));
    vi.stubGlobal('fetch', call);
    expect(await verifyChain(options)).toMatchObject({ valid: true });
    expect(call).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });

  it('fails when identity refuses the token or fiscal does not answer 200', async () => {
    await expect(verifyChain({ ...options, fetch: () => json({}, 401) })).rejects.toThrow('identity token request failed: 401');
    const down = (url: string | URL | Request) => (String(url).includes('/oauth/') ? json({ access_token: 'tok' }) : json({}, 503));
    await expect(verifyChain({ ...options, fetch: down as typeof fetch })).rejects.toThrow('verify-chain failed: 503');
  });
});
