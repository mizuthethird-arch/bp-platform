import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const caddyfile = readFileSync('caddy/Caddyfile', 'utf8');
const makefile = readFileSync('Makefile', 'utf8');
const gitignore = readFileSync('.gitignore', 'utf8');

describe('caddy/Caddyfile', () => {
  it.each([
    ['https://bp.localhost', 'gateway:3000'],
    ['https://pedir.bp.localhost', 'gateway:3000'],
  ])('serves %s with the internal CA and sends /api/v1/* to %s', (site, upstream) => {
    const block = caddyfile.split(/^(?=https:\/\/)/m).find((part) => part.startsWith(site + ' {'));
    expect(block, site).toBeDefined();
    expect(block).toContain('tls internal');
    expect(block).toContain(`reverse_proxy ${upstream}`);
    expect(block).toContain('/api/v1/*');
  });

  it('sends the customer account pages to the prerendered public site in both site blocks', () => {
    const matchers = caddyfile.match(/^\s*path \/ .*$/gm) ?? [];
    expect(matchers).toHaveLength(2);
    for (const line of matchers) expect(line).toContain('/cuenta* /entrar* /auth/reset*');
  });

  it('sends the legal pages to the prerendered public site in both site blocks', () => {
    const matchers = caddyfile.match(/^\s*path \/ .*$/gm) ?? [];
    expect(matchers).toHaveLength(2);
    for (const line of matchers) expect(line).toContain('/privacidad* /aviso-legal* /cookies*');
  });

  it('does not open the admin API to the Docker network', () => {
    expect(caddyfile).not.toContain('0.0.0.0');
  });
});

describe('make trust-ca', () => {
  it('has the target and keeps the exported root certificate out of git', () => {
    expect(makefile).toMatch(/^trust-ca:/m);
    expect(makefile).toContain('bash scripts/platform.sh trust-ca');
    expect(gitignore).toContain('caddy/root.crt');
  });

  it('exports Caddy root CA from the container and installs it for this OS', () => {
    const result = spawnSync('bash', ['scripts/platform.sh', 'trust-ca'], {
      encoding: 'utf8',
      env: { ...process.env, PLATFORM_DRY_RUN: '1' },
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt caddy/root.crt');
    expect(result.stdout).toMatch(/certutil|security add-trusted-cert|update-ca-certificates/);
  });
});

describe('dish photos through Caddy', () => {
  const caddyfile = readFileSync('caddy/Caddyfile', 'utf8');

  it('serves /media/<key> from the key in the bp-media bucket, without the /media prefix', () => {
    expect(caddyfile).toMatch(/handle_path \/media\/\* \{\s+rewrite \* \/bp-media\{uri\}/);
  });

  it.each(['Origin', 'Methods', 'Headers'])(
    'sends one Access-Control-Allow-%s on uploads, so the browser accepts the answer',
    (name) => {
      expect(caddyfile).toContain(`header_down -Access-Control-Allow-${name}`);
    },
  );
});

describe('the original photo, which may carry location data', () => {
  const caddyfile = readFileSync('caddy/Caddyfile', 'utf8');

  it('is not served from bp.localhost/media', () => {
    expect(caddyfile).toMatch(/handle \/media\/\*\/original \{\s+respond 404/);
  });

  it('cannot be read from the upload host, which only takes uploads', () => {
    expect(caddyfile).toMatch(/@read method GET HEAD\s+respond @read 404/);
  });
});
