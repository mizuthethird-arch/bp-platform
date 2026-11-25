import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Service = {
  profiles?: string[];
  ports?: string[];
  healthcheck?: unknown;
  build?: { context: string; target: string };
  secrets?: string[];
};
const { services } = parse(readFileSync('compose.yaml', 'utf8')) as { services: Record<string, Service> };

describe('push-sink in compose.yaml', () => {
  it('builds from mocks/push-sink, starts with the infra and has a healthcheck', () => {
    const service = services['push-sink'];
    expect(service?.build).toMatchObject({ context: './mocks/push-sink', target: 'dev' });
    expect(service?.profiles).toBeUndefined();
    expect(service?.healthcheck).toBeDefined();
    expect(service?.ports).toContain('127.0.0.1:4030:4030');
  });

  it('reads the local VAPID public key from the Docker secret and never the private key', () => {
    expect(services['push-sink']?.secrets).toEqual(['vapid_public_key']);
  });

  it('is started by the platform script with the rest of the mocks', () => {
    expect(readFileSync('scripts/platform.sh', 'utf8')).toMatch(/^INFRA=".*\bpush-sink\b/m);
  });
});
