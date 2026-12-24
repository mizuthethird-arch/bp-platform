import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Service = { image?: string; ports?: string[]; healthcheck?: unknown };
const compose = parse(readFileSync('compose.yaml', 'utf8')) as { services: Record<string, Service> };
const INFRA = ['caddy', 'mysql', 'rabbitmq', 'valkey', 'clickhouse', 'seaweedfs', 'lgtm'];

describe('compose.yaml infra', () => {
  it('defines every infra container', () => {
    for (const name of INFRA) expect(compose.services[name], name).toBeDefined();
  });

  it('pins every image to a tag that is not latest', () => {
    for (const name of INFRA) {
      expect(compose.services[name].image, name).toMatch(/:[\w.-]+$/);
      expect(compose.services[name].image, name).not.toMatch(/:latest$/);
    }
  });

  it('uses the images the platform asks for', () => {
    const images = INFRA.map((name) => compose.services[name].image ?? '').join(' ');
    expect(images).toMatch(/mysql:8\.4\.\d+@sha256:[0-9a-f]{64}/);
    expect(images).toMatch(/rabbitmq:4-management/);
    expect(images).toMatch(/valkey\/valkey:8/);
    expect(compose.services.clickhouse?.image).toBe('clickhouse/clickhouse-server:26.8');
    expect(images).toMatch(/chrislusf\/seaweedfs:/);
    expect(images).toMatch(/grafana\/otel-lgtm:/);
    expect(images).toMatch(/caddy:2/);
  });

  it('binds every published port to 127.0.0.1, except Caddy, which the owner may open to the bar Wi-Fi with LAN_BIND', () => {
    for (const [name, service] of Object.entries(compose.services)) {
      for (const port of service.ports ?? []) expect(port, name).toMatch(name === 'caddy' ? /^\$\{LAN_BIND:-127\.0\.0\.1\}:/ : /^127\.0\.0\.1:/);
    }
  });

  it('exposes the RabbitMQ management UI on 127.0.0.1:15672', () => {
    expect(compose.services.rabbitmq?.ports).toContain('127.0.0.1:15672:15672');
  });

  it('gives every infra container a healthcheck', () => {
    for (const name of INFRA) expect(compose.services[name]?.healthcheck, name).toBeDefined();
  });
});
