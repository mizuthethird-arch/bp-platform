import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Service = {
  profiles?: string[];
  ports?: string[];
  healthcheck?: unknown;
  build?: { context: string; target: string };
  environment?: Record<string, string>;
};
const { services } = parse(readFileSync('compose.yaml', 'utf8')) as { services: Record<string, Service> };

describe('printer-sim in compose.yaml', () => {
  it('builds from mocks/printer-sim, starts with the infra and has a healthcheck', () => {
    const service = services['printer-sim'];
    expect(service?.build).toMatchObject({ context: './mocks/printer-sim', target: 'dev' });
    expect(service?.profiles).toBeUndefined();
    expect(service?.healthcheck).toBeDefined();
  });

  it('publishes the web view and one TCP port per printer on the host', () => {
    const service = services['printer-sim'];
    expect(service?.ports).toEqual(['127.0.0.1:4020:4020', '127.0.0.1:9100:9100', '127.0.0.1:9101:9101']);
    expect(service?.environment?.PRINTERS).toBe('bar:9100,kitchen:9101');
  });

  it('is started by the platform script with the rest of the mocks', () => {
    expect(readFileSync('scripts/platform.sh', 'utf8')).toMatch(/^INFRA=".*\bprinter-sim\b/m);
  });

  it('serves the web view on printer.bp.localhost through Caddy', () => {
    const caddyfile = readFileSync('caddy/Caddyfile', 'utf8');
    const block = caddyfile.split(/^(?=https:\/\/)/m).find((part) => part.startsWith('https://printer.bp.localhost {'));
    expect(block).toContain('tls internal');
    expect(block).toContain('reverse_proxy printer-sim:4020');
  });
});
