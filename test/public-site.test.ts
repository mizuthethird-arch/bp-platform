import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Service = {
  profiles?: string[];
  image?: string;
  environment?: Record<string, string>;
  depends_on?: Record<string, { condition: string }>;
  volumes?: string[];
  restart?: string;
};
const { services } = parse(readFileSync('compose.yaml', 'utf8')) as { services: Record<string, Service> };
const caddyfile = readFileSync('caddy/Caddyfile', 'utf8');
const nginx = readFileSync('nginx/public-site.conf', 'utf8');
const makefile = readFileSync('Makefile', 'utf8');
const bp = caddyfile.split(/^(?=https:\/\/)/m).find((part) => part.startsWith('https://bp.localhost {')) as string;
const lan = caddyfile.split(/^(?=https:\/\/)/m).find((part) => part.startsWith('https://{$LAN_HOST')) as string;

describe('the public site in compose.yaml', () => {
  it('builds the pages from the gateway once, then serves them with nginx', () => {
    expect(services['public-build']?.profiles).toEqual(['core']);
    expect(services['public-build']?.restart).toBe('no');
    expect(services['public-build']?.environment?.['API_BASE']).toBe('http://gateway:3000/api/v1');
    expect(services['public-build']?.depends_on?.['gateway']?.condition).toBe('service_healthy');
    expect(services['public-site']?.profiles).toEqual(['core']);
    expect(services['public-site']?.image).toMatch(/^nginx:[\d.]+-alpine/);
    expect(services['public-site']?.depends_on?.['public-build']?.condition).toBe('service_completed_successfully');
  });

  it('shares the build with nginx as a read-only folder', () => {
    expect(services['public-build']?.volumes).toContain('public-site:/app/dist');
    expect(services['public-site']?.volumes).toContain('public-site:/usr/share/nginx/html:ro');
  });
});

describe('Caddy routes the public pages and leaves the panel alone', () => {
  it('sends the pages, their copies in the other languages and the site assets to the public site on the LAN host', () => {
    expect(lan).toMatch(/@public \{\s*path \/ \/carta\* \/hoy\* \/visitanos\* \/agenda\* \/historia\* \/reservar\* \/tarjeta-regalo\* \/pedir\* \/pedido \/pedido\/\* \/cuenta\* \/entrar\* \/restablecer\* \/privacidad\* \/aviso-legal\* \/cookies\* \/gl \/gl\/\* \/en \/en\/\* \/pt \/pt\/\* \/p\/\*/);
    expect(lan).toContain('reverse_proxy public-site:80');
  });

  it('leaves the websocket of the panel dev server (its hot reload also uses /) to the panel', () => {
    expect(lan.match(/@public \{[^}]*\}/s)?.[0]).toContain('not header Upgrade websocket');
    expect(bp.match(/@public \{[^}]*\}/s)?.[0]).toContain('not header Upgrade websocket');
  });

  it('leaves the ping that the Vite client sends after a lost connection to the panel, or the panel reloads itself', () => {
    expect(lan.match(/@public \{[^}]*\}/s)?.[0]).toContain('not header Accept *text/x-vite-ping*');
    expect(bp.match(/@public \{[^}]*\}/s)?.[0]).toContain('not header Accept *text/x-vite-ping*');
  });

  it('keeps the API first and everything else, panel, console and login, on the panel host', () => {
    expect(bp.indexOf('handle /api/v1/*')).toBeLessThan(bp.indexOf('handle @public'));
    expect(bp.indexOf('handle @public')).toBeLessThan(bp.lastIndexOf('reverse_proxy panel:5173'));
    for (const path of ['/dashboard', '/console', '/login']) expect(bp.match(/@public \{[^}]*\}/s)?.[0]).not.toContain(path);
  });
});

describe('nginx for the public site', () => {
  it('sends the CSP of the build, keeps clickjacking out and sets no cookie', () => {
    expect(nginx).toContain('include /usr/share/nginx/html/csp.conf;');
    expect(nginx).toContain('add_header Content-Security-Policy $bp_csp always;');
    expect(nginx).toContain('add_header X-Content-Type-Options nosniff always;');
    expect(nginx.toLowerCase()).not.toContain('set-cookie');
    expect(nginx).not.toContain('add_header Set-Cookie');
  });

  it('serves each page from its folder and returns 404 for anything else', () => {
    expect(nginx).toContain('try_files $uri $uri/index.html =404;');
  });

  it('compresses text, so a phone downloads less', () => {
    expect(nginx).toContain('gzip on;');
    expect(nginx).toMatch(/gzip_types[^;]*application\/javascript/);
  });

  it('keeps the hashed-less assets short-lived', () => {
    expect(nginx).toMatch(/location \/p\/ \{[^}]*expires 5m;/s);
  });
});

describe('make public-build', () => {
  it('runs the build container and starts the site', () => {
    expect(makefile).toContain('public-build:');
    expect(makefile).toContain('bash scripts/platform.sh public-build');
  });
});

describe('the CI job builds the public site after the seed', () => {
  const workflow = readFileSync('.github/workflows/e2e.yml', 'utf8');

  it('clones bp-public-pwa and runs make public-build after make seed and before the specs', () => {
    expect(workflow).toContain('bp-public-pwa');
    expect(workflow.indexOf('run: make seed')).toBeLessThan(workflow.indexOf('run: make public-build'));
    expect(workflow.indexOf('run: make public-build')).toBeLessThan(workflow.indexOf('run: make e2e'));
  });
});
