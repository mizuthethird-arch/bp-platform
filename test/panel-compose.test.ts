import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Service = { profiles?: string[]; build?: { context: string; target?: string }; environment?: Record<string, string> };
const compose = readFileSync('compose.yaml', 'utf8');
const { services } = parse(compose) as { services: Record<string, Service> };
const caddyfile = readFileSync('caddy/Caddyfile', 'utf8');
const site = caddyfile.split(/^(?=https:\/\/)/m).find((part) => part.startsWith('https://bp.localhost {')) ?? '';

describe('the monolith', () => {
  it('is in no container, setting, secret or clone list', () => {
    expect(compose).not.toMatch(/legacy|dasboard-backend/);
    expect(readdirSync('env').filter((file) => file.startsWith('legacy'))).toEqual([]);
    expect(existsSync('legacy')).toBe(false);
    for (const file of ['.github/workflows/e2e.yml', '.github/actions/prepare/action.yml', 'scripts/platform.sh', 'scripts/gen-secrets.ts']) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/legacy|dasboard-backend/);
    }
  });
});

describe('panel in compose.yaml', () => {
  it('runs the frontend repo with pnpm dev against the gateway', () => {
    expect(services.panel?.build?.context).toContain('dashboard-frontend-bar-praza-project');
    expect(services.panel?.environment?.API_URL).toBe('http://gateway:3000/');
    expect(services.panel?.profiles).toBeUndefined();
  });

  it('builds the dev target by default and the static Caddy target with PANEL_MODE=static', () => {
    expect(services.panel?.build?.target).toBe('${PANEL_MODE:-dev}');
  });
});

describe('https://bp.localhost in the Caddyfile', () => {
  it('sends /api/v1/* to the gateway and everything else to the panel', () => {
    expect(site).toContain('reverse_proxy gateway:3000');
    expect(site).toContain('reverse_proxy panel:5173');
  });

  it.each([
    ['Content-Security-Policy', `"default-src 'self'; script-src 'self'; connect-src 'self' wss://bp.localhost https://media.bp.localhost; img-src 'self' data:; frame-ancestors 'none'; form-action 'self'; base-uri 'self'"`],
    ['Strict-Transport-Security', '"max-age=31536000; includeSubDomains"'],
    ['X-Content-Type-Options', 'nosniff'],
    ['Referrer-Policy', 'no-referrer'],
    ['Permissions-Policy', '"camera=(self), microphone=(), geolocation=()"'],
  ])('sends the %s header', (name, value) => {
    expect(site).toContain(`${name} ${value}`);
  });

  it('proxies the console WebSocket without buffering', () => {
    expect(site).toContain('/api/v1/console/stream');
    expect(site).toContain('flush_interval -1');
  });
});

describe('docs/adr/006-valkey.md', () => {
  it('records Valkey and its uses in ADR-006', () => {
    const adr = readFileSync('docs/adr/006-valkey.md', 'utf8');
    for (const word of ['BSD', 'rate limits', 'permission cache', 'session denylist', 'job locks']) {
      expect(adr).toContain(word);
    }
    expect(readFileSync('README.md', 'utf8')).toContain('docs/adr/006-valkey.md');
  });
});
