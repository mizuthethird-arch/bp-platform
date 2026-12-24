import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Service = {
  profiles?: string[];
  build?: { context: string; target?: string };
  environment?: Record<string, string>;
  env_file?: string;
  depends_on?: Record<string, { condition: string }>;
  healthcheck?: unknown;
  secrets?: unknown[];
  restart?: string;
};
const { services } = parse(readFileSync('compose.yaml', 'utf8')) as { services: Record<string, Service> };
const caddyfile = readFileSync('caddy/Caddyfile', 'utf8');
const site = caddyfile.split(/^(?=https:\/\/)/m).find((part) => part.startsWith('https://bp.localhost {')) ?? '';
const envExample = readFileSync('env/legacy.env.example', 'utf8');

describe('legacy and legacy-migrate in compose.yaml', () => {
  it('builds legacy from the monolith repo, target dev, and starts it with the infra', () => {
    expect(services.legacy?.build?.context).toContain('dasboard-backend-bar-praza-project');
    expect(services.legacy?.build?.target).toBe('dev');
    expect(services.legacy?.profiles).toBeUndefined();
    expect(services.legacy?.healthcheck).toBeDefined();
  });

  it('points legacy at the shared MySQL database legacy, Mailpit and the __Host- cookie prefix', () => {
    expect(envExample).toMatch(/^DB_NAME=legacy$/m);
    expect(envExample).toMatch(/^DB_HOST=mysql$/m);
    expect(envExample).toMatch(/^MAIL_SMTP_HOST=mailpit$/m);
    expect(envExample).toMatch(/^COOKIE_NAME_PREFIX=__Host-$/m);
    expect(envExample).toMatch(/^COOKIE_SECURE=true$/m);
    expect(services.legacy?.env_file).toBe('env/legacy.env');
  });

  it('keeps passwords out of the env file and reads them from Docker secrets', () => {
    expect(envExample).not.toMatch(/^(DB_PASSWORD|JWT_SIGNING_KEYS|MAGIC_LINK_CODE_PEPPER)=/m);
    expect(JSON.stringify(services.legacy?.secrets)).toContain('db_password_legacy');
    expect(JSON.stringify(services['legacy-migrate']?.secrets)).toContain('db_migrator_password_legacy');
  });

  it('runs the migrations once, as the migrator user, before legacy starts', () => {
    expect(services['legacy-migrate']?.restart).toBe('no');
    expect(services.legacy?.depends_on?.['legacy-migrate']?.condition).toBe('service_completed_successfully');
    expect(services['legacy-migrate']?.depends_on?.mysql?.condition).toBe('service_healthy');
  });
});

describe('panel in compose.yaml', () => {
  it('runs the frontend repo with pnpm dev against the legacy API', () => {
    expect(services.panel?.build?.context).toContain('dashboard-frontend-bar-praza-project');
    expect(services.panel?.environment?.API_URL).toBe('http://legacy:3000/');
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
    expect(site).not.toContain('legacy:3000');
  });

  it('trusts two proxy hops in the monolith: Caddy and the gateway', () => {
    expect(readFileSync('env/legacy.env.example', 'utf8')).toContain('TRUST_PROXY=2');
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

describe('with-secrets.sh', () => {
  const script = readFileSync('legacy/with-secrets.sh', 'utf8');
  it('exports the monolith secrets from /run/secrets and runs the given command', () => {
    for (const name of ['DB_PASSWORD', 'JWT_SIGNING_KEYS', 'JWT_ACTIVE_KID', 'MAGIC_LINK_CODE_PEPPER']) expect(script).toContain(name);
    expect(script).toContain('exec "$@"');
  });
});

describe('T037 legacy shares its auth rate limits in Valkey', () => {
  it('points legacy at the valkey container and waits for it', () => {
    expect(envExample).toMatch(/^VALKEY_URL=redis:\/\/valkey:6379$/m);
    expect(services.legacy?.depends_on?.valkey?.condition).toBe('service_healthy');
  });

  it('records Valkey and its uses in ADR-006', () => {
    const adr = readFileSync('docs/adr/006-valkey.md', 'utf8');
    for (const word of ['BSD', 'rate limits', 'permission cache', 'session denylist', 'job locks']) {
      expect(adr).toContain(word);
    }
    expect(readFileSync('README.md', 'utf8')).toContain('docs/adr/006-valkey.md');
  });
});
