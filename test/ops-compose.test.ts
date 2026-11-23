import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Service = { healthcheck?: { test: string[]; interval: string; retries: number } };
const { services } = parse(readFileSync('compose.yaml', 'utf8')) as { services: Record<string, Service> };

describe('ops in compose.yaml', () => {
  it('reports healthy only when /readyz answers, so MySQL and RabbitMQ are both up', () => {
    const check = services['ops']?.healthcheck;
    expect(check?.test.join(' ')).toContain('http://localhost:3000/readyz');
    expect(check?.retries).toBeGreaterThan(0);
  });
});
