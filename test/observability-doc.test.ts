import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const doc = readFileSync('docs/observability.md', 'utf8');

describe('docs/observability.md', () => {
  it('says how to read service logs and open Grafana', () => {
    expect(doc).toContain('make logs s=<svc>');
    expect(doc).toContain('http://127.0.0.1:3001');
  });

  it('says how to find a trace from an X-Request-Id', () => {
    expect(doc).toContain('X-Request-Id');
    expect(doc).toContain('Explore');
    expect(doc).toContain('Loki');
    expect(doc).toContain('Tempo');
    expect(doc).toMatch(/\{service_name="[^"]+"\} \| req_id = "<X-Request-Id>"/);
  });

  it('says how a service turns telemetry on', () => {
    expect(doc).toContain('OTEL_EXPORTER_OTLP_ENDPOINT=http://lgtm:4318');
    expect(doc).toContain('node --import @barpraza/service-kit/dist/instrument.js');
  });

  it('lists the dashboards and the MySQL monitor user', () => {
    for (const name of ['Services', 'RabbitMQ', 'MySQL', 'Funnel', 'Errors by service']) expect(doc).toContain(name);
    expect(doc).toContain('otel_monitor');
    expect(doc).toContain('make reset');
  });

  it('says the monolith is not instrumented yet', () => {
    expect(doc).toMatch(/legacy[^\n]*not instrumented/i);
  });

  it('is linked from the README', () => {
    expect(readFileSync('README.md', 'utf8')).toContain('docs/observability.md');
  });
});
