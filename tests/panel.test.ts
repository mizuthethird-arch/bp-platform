import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const curl = (...args: string[]) => execFileSync('curl', ['-sk', '-i', ...args], { encoding: 'utf8' });

describe('identity and the panel behind Caddy', () => {
  it('answers the CSRF call on https://bp.localhost with 204 and a __Host-bp_csrf cookie', () => {
    const response = curl('https://bp.localhost/api/v1/staff/auth/csrf');
    expect(response.split('\r\n')[0]).toContain('204');
    expect(response).toMatch(/set-cookie: __Host-bp_csrf=/i);
  });

  it('serves the panel on https://bp.localhost/', () => {
    expect(curl('https://bp.localhost/')).toContain('<div id="root">');
  });
});
