import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const caddyfile = readFileSync('caddy/Caddyfile', 'utf8');
const makefile = readFileSync('Makefile', 'utf8');
const gitignore = readFileSync('.gitignore', 'utf8');

const PUBLIC_PATHS = ['/carta*', '/hoy*', '/visitanos*', '/agenda*', '/historia*', '/reservar*', '/tarjeta-regalo*', '/pedir*', '/pedido', '/pedido/*', '/cuenta*', '/entrar*', '/restablecer*', '/privacidad*', '/aviso-legal*', '/cookies*', '/gl', '/gl/*', '/en', '/en/*', '/pt', '/pt/*', '/p/*'];
const siteBlock = (host: string) => caddyfile.split(/^(?=https:\/\/)/m).find((part) => part.startsWith(host + ' {')) ?? '';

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

  it('serves the public site from https://public.bp.localhost, with the API and photos but no panel and no console stream', () => {
    const block = siteBlock('https://public.bp.localhost');
    expect(block).toContain('tls internal');
    expect(block).toContain('reverse_proxy public-site:80');
    expect(block).toContain('reverse_proxy gateway:3000');
    expect(block).not.toContain('panel:5173');
    expect(block).not.toContain('/api/v1/console/stream');
    expect(block).not.toContain('@public');
  });

  it.each(PUBLIC_PATHS)('sends %s from the panel host to the public host and never to the panel', (path) => {
    const matcher = siteBlock('https://bp.localhost').match(/@public \{\s*path ([^\n]*)/)?.[1] ?? '';
    expect(matcher.split(' ')).toContain(path);
    expect(siteBlock('https://bp.localhost')).toContain('redir https://public.bp.localhost{uri} 308');
  });

  it('keeps the dashboard root and its login on the panel host', () => {
    const matcher = siteBlock('https://bp.localhost').match(/@public \{\s*path ([^\n]*)/)?.[1] ?? '';
    for (const path of ['/', '/login', '/dashboard', '/console']) expect(matcher.split(' ')).not.toContain(path);
  });

  it('still serves the public pages from the LAN host, so a phone needs one name', () => {
    const matchers = caddyfile.match(/^\s*path \/ .*$/gm) ?? [];
    expect(matchers).toHaveLength(1);
    for (const path of PUBLIC_PATHS) expect(matchers[0]).toContain(path);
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

describe('invoice photos on the host of the panel', () => {
  it.each(['https://bp.localhost', 'https://{$LAN_HOST:bar.bp.invalid}'])(
    'go from %s to the bucket with the host their signature was made for',
    (host) => {
      expect(siteBlock(host)).toMatch(
        /handle \/bp-invoices\/\* \{\s+reverse_proxy seaweedfs:8333 \{\s+header_up Host media\.bp\.localhost\s+header_up X-Forwarded-Host media\.bp\.localhost\s+\}\s+\}/,
      );
    },
  );

  it('are not on the public site', () => {
    expect(siteBlock('https://public.bp.localhost')).not.toContain('bp-invoices');
  });
});

describe('photo uploads on the host of the panel', () => {
  it.each(['https://bp.localhost', 'https://{$LAN_HOST:bar.bp.invalid}'])(
    'go from %s to the bucket with the host their signature was made for, and only with PUT',
    (host) => {
      expect(siteBlock(host)).toMatch(
        /@photo_upload \{\s+method PUT\s+path \/bp-media\/\*\s+\}\s+handle @photo_upload \{\s+reverse_proxy seaweedfs:8333 \{\s+header_up Host media\.bp\.localhost\s+header_up X-Forwarded-Host media\.bp\.localhost\s+\}\s+\}/,
      );
      expect(siteBlock(host)).not.toMatch(/handle \/bp-media/);
    },
  );

  it('are not on the public site', () => {
    expect(siteBlock('https://public.bp.localhost')).not.toContain('photo_upload');
  });
});

describe('the original photo, which may carry location data', () => {
  const caddyfile = readFileSync('caddy/Caddyfile', 'utf8');

  it('is not served from bp.localhost/media', () => {
    expect(caddyfile).toMatch(/handle \/media\/\*\/original \{\s+respond 404/);
  });

  it('cannot be read from the upload host, which only takes uploads', () => {
    expect(caddyfile).toMatch(/@read \{\s+method GET HEAD\s+not path \/bp-invoices\/\*\s+\}\s+respond @read 404/);
  });
});
