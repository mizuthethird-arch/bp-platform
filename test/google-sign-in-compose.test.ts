import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Service = {
  environment?: Record<string, string>;
  volumes?: string[];
  depends_on?: Record<string, { condition: string }>;
  networks?: Record<string, { aliases?: string[] }>;
};
const { services } = parse(readFileSync('compose.yaml', 'utf8')) as { services: Record<string, Service> };
const caddyfile = readFileSync('caddy/Caddyfile', 'utf8');
const identityEnv = readFileSync('env/identity.env.example', 'utf8').split('\n');
const ISSUER = 'https://oauth.bp.localhost/google';
const CADDY_ROOT = '/caddy-data/caddy/pki/authorities/local/root.crt';

describe('the Google mock through Caddy', () => {
  const block = caddyfile.split(/^(?=https:\/\/)/m).find((part) => part.startsWith('https://oauth.bp.localhost {'));

  it('serves https://oauth.bp.localhost from mock-oauth2-server with the internal CA', () => {
    expect(block).toBeDefined();
    expect(block).toContain('tls internal');
    expect(block).toContain('reverse_proxy oauth:8080');
  });

  it('lets services reach the same issuer URL as the browser', () => {
    expect(services['caddy']?.networks?.default?.aliases).toContain('oauth.bp.localhost');
  });
});

describe('identity signs in with the Google mock', () => {
  const identity = services['identity'] as Service;

  it.each([`GOOGLE_ISSUER=${ISSUER}`, 'GOOGLE_CLIENT_ID=bp', 'GOOGLE_CLIENT_SECRET=mock-secret'])('sets %s', (line) => {
    expect(identityEnv).toContain(line);
  });

  it('trusts the Caddy root certificate and starts after Caddy', () => {
    expect(identity.volumes).toContain('caddy-data:/caddy-data:ro');
    expect(identity.environment?.['NODE_EXTRA_CA_CERTS']).toBe(CADDY_ROOT);
    expect(identity.depends_on?.caddy?.condition).toBe('service_healthy');
  });
});

describe('the panel shows "Continuar con Google"', () => {
  const panel = services['panel'] as Service;

  it('sends the browser to the mock authorize endpoint with the bp client', () => {
    expect(panel.environment?.['VITE_GOOGLE_AUTHORIZE_URL']).toBe(`${ISSUER}/authorize`);
    expect(panel.environment?.['VITE_GOOGLE_CLIENT_ID']).toBe('bp');
  });
});
