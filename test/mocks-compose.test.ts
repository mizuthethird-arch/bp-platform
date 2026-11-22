import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { WIREMOCK_PROVIDERS } from './mock-providers.ts';

type Service = { image?: string; ports?: string[]; healthcheck?: unknown; volumes?: string[]; command?: string[] };
const compose = parse(readFileSync('compose.yaml', 'utf8')) as { services: Record<string, Service> };

describe('compose.yaml mock providers', () => {
  it.each(['mailpit', 'wiremock'])('pins %s to a version and gives it a healthcheck', (name) => {
    expect(compose.services[name]?.image, name).toMatch(/:v?\d[\w.-]*$/);
    expect(compose.services[name]?.healthcheck, name).toBeDefined();
  });

  it('uses the images the task names', () => {
    expect(compose.services.mailpit?.image).toMatch(/^axllent\/mailpit:/);
    expect(compose.services.oauth?.image).toMatch(/^ghcr\.io\/navikt\/mock-oauth2-server:/);
    expect(compose.services.wiremock?.image).toMatch(/^wiremock\/wiremock:/);
  });

  it('publishes the Mailpit UI and API on 127.0.0.1:8025', () => {
    expect(compose.services.mailpit?.ports).toContain('127.0.0.1:8025:8025');
  });

  it('mounts one mappings folder per WireMock provider', () => {
    const volumes = compose.services.wiremock?.volumes ?? [];
    for (const provider of WIREMOCK_PROVIDERS) {
      expect(volumes, provider).toContain(`./mocks/wiremock/${provider}/mappings:/home/wiremock/mappings/${provider}:ro`);
    }
  });

  it('configures SeaweedFS S3 from seaweedfs/s3.json', () => {
    const service = compose.services.seaweedfs;
    expect(service?.command?.join(' ')).toContain('-s3.config=/etc/seaweedfs/s3.json');
    expect(service?.volumes).toContain('./seaweedfs/s3.json:/etc/seaweedfs/s3.json:ro');
  });

  it('creates the three buckets with a one-shot job', () => {
    const text = JSON.stringify(compose.services['seaweedfs-init']);
    for (const bucket of ['bp-photos', 'bp-exports', 'bp-invoices']) expect(text).toContain(bucket);
  });
});

describe('compose.yaml oauth', () => {
  it('pins the image, loads the JSON config and binds to 127.0.0.1', () => {
    const service = compose.services.oauth as Service & { environment?: Record<string, string> };
    expect(service.image).toMatch(/:\d[\w.-]*$/);
    expect(service.environment?.JSON_CONFIG_PATH).toBe('/config/config.json');
    expect(service.ports).toContain('127.0.0.1:8082:8080');
  });
});
