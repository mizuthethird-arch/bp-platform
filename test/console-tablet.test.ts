import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';

const caddyfile = readFileSync('caddy/Caddyfile', 'utf8');
const makefile = readFileSync('Makefile', 'utf8');
const gitignore = readFileSync('.gitignore', 'utf8');
const compose = parse(readFileSync('compose.yaml', 'utf8')) as {
  services: Record<string, { ports?: string[]; environment?: Record<string, string> }>;
};
const lanBlock = caddyfile.split(/^(?=https:\/\/)/m).find((part) => part.startsWith('https://{$LAN_HOST')) ?? '';

describe('the bar Wi-Fi address in the Caddyfile', () => {
  it('answers a client that sends an IP address and no name with the LAN certificate', () => {
    expect(caddyfile).toMatch(/^\{\s+default_sni \{\$LAN_HOST:bar\.bp\.invalid\}\s+\}/);
  });

  it('serves the panel on LAN_HOST with the internal CA', () => {
    expect(lanBlock).toContain('tls internal');
    expect(lanBlock).toContain('reverse_proxy panel:5173');
    expect(lanBlock).toContain('reverse_proxy gateway:3000');
  });

  it('keeps the live streams unbuffered', () => {
    expect(lanBlock).toMatch(/handle \/api\/v1\/console\/stream \{\s+reverse_proxy gateway:3000 \{\s+flush_interval -1/);
    expect(lanBlock).toMatch(/handle \/api\/v1\/orders\/\*\/events \{\s+reverse_proxy gateway:3000 \{\s+flush_interval -1/);
  });

  it('never serves the original photo', () => {
    expect(lanBlock).toMatch(/handle \/media\/\*\/original \{\s+respond 404/);
  });

  it('sends the security headers', () => {
    expect(lanBlock).toContain('Strict-Transport-Security');
    expect(lanBlock).toContain('X-Content-Type-Options nosniff');
  });
});

describe('the LAN in compose', () => {
  it('publishes Caddy on LAN_BIND, which stays on loopback unless the owner opens it', () => {
    expect(compose.services.caddy?.ports).toEqual(['${LAN_BIND:-127.0.0.1}:80:80', '${LAN_BIND:-127.0.0.1}:443:443']);
  });

  it('hands LAN_HOST to Caddy, with a name that never resolves when it is unset', () => {
    expect(compose.services.caddy?.environment?.LAN_HOST).toBe('${LAN_HOST:-bar.bp.invalid}');
  });

  it.each(['gateway', 'identity'])('lets %s accept the LAN origin only when LAN_HOST is set', (name) => {
    expect(compose.services[name]?.environment?.CSRF_ALLOWED_ORIGINS).toBe(
      'https://bp.localhost,https://public.bp.localhost${LAN_HOST:+,https://${LAN_HOST}}',
    );
  });
});

describe('make export-ca', () => {
  const run = () =>
    spawnSync('bash', ['scripts/platform.sh', 'export-ca'], {
      encoding: 'utf8',
      env: { ...process.env, PLATFORM_DRY_RUN: '1' },
    });

  it('has the target and keeps the tablet copy out of git', () => {
    expect(makefile).toMatch(/^export-ca:/m);
    expect(makefile).toContain('bash scripts/platform.sh export-ca');
    expect(gitignore).toContain('caddy/bp-bar-root.crt');
  });

  it('copies the Caddy root certificate for the tablet and points to the runbook', () => {
    const result = run();
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(
      'docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt caddy/bp-bar-root.crt',
    );
    expect(result.stdout).toContain('docs/runbooks/console-tablet.md');
  });

  it('never prints the private key', () => {
    expect(run().stdout).not.toMatch(/root\.key/);
  });
});

describe('docs/runbooks/console-tablet.md', () => {
  const path = 'docs/runbooks/console-tablet.md';

  it('exists', () => {
    expect(existsSync(path)).toBe(true);
  });

  it.each([
    'Start the stack for the bar Wi-Fi',
    'Export the certificate',
    'Pair the tablet',
    'Install the console',
    'Switch person with a PIN',
    'Forget the device',
    'When the Wi-Fi drops',
    'Limits',
  ])('has the section %s', (title) => {
    expect(readFileSync(path, 'utf8')).toContain(`## ${title}`);
  });
});
