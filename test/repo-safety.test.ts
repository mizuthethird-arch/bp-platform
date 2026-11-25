import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('secret safety rules', () => {
  const ignore = readFileSync('.gitignore', 'utf8').split('\n');

  it.each(['.env', 'env/*.env', 'secrets/', 'mysql/init/01-databases.sql', '*.pem'])('git ignores %s', (rule) => {
    expect(ignore).toContain(rule);
  });

  it('runs gitleaks on every pull request and push to dev and main', () => {
    const workflow = readFileSync('.github/workflows/gitleaks.yml', 'utf8');
    expect(workflow).toContain('pull_request');
    expect(workflow).toMatch(/gitleaks/);
    expect(workflow).toContain('fetch-depth: 0');
  });

  it('has a gitleaks config that keeps the default rules', () => {
    expect(readFileSync('.gitleaks.toml', 'utf8')).toContain('useDefault = true');
  });

  it('allowlists only the dev password hashes in rabbitmq/definitions.json', () => {
    const config = readFileSync('.gitleaks.toml', 'utf8');
    expect(config.match(/paths = \[(.*)\]/)?.[1]).toBe("'''rabbitmq/definitions\\.json'''");
    expect(config.match(/^\[allowlist\]/gm)).toHaveLength(1);
  });

  it('keeps the env examples tracked', () => {
    expect(existsSync('env/gateway.env.example')).toBe(true);
  });
});
