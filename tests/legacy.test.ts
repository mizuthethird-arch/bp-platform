import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const curl = (...args: string[]) => execFileSync('curl', ['-sk', '-i', ...args], { encoding: 'utf8' });
const compose = (...args: string[]) => execFileSync('docker', ['compose', ...args], { encoding: 'utf8' });

describe('legacy monolith behind Caddy', () => {
  it('answers the CSRF call on https://bp.localhost with 204 and a __Host-bp_csrf cookie', () => {
    const response = curl('https://bp.localhost/api/v1/staff/auth/csrf');
    expect(response.split('\r\n')[0]).toContain('204');
    expect(response).toMatch(/set-cookie: __Host-bp_csrf=/i);
  });

  it('has /readyz of the legacy container answer 200', () => {
    const status = compose('exec', '-T', 'legacy', 'node', '-e', "fetch('http://127.0.0.1:3000/readyz').then(r=>console.log(r.status))");
    expect(status.trim()).toBe('200');
  });

  it('serves the panel on https://bp.localhost/', () => {
    expect(curl('https://bp.localhost/')).toContain('<div id="root">');
  });
});
