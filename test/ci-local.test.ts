import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

let repo: string;

function workflow(name: string, on: string): void {
  writeFileSync(join(repo, '.github', 'workflows', name), `name: x\non:\n${on}\njobs: {}\n`);
}

function ciLocal(args: string[], env: Record<string, string> = {}) {
  return spawnSync('bash', ['scripts/ci-local.sh', ...args], {
    encoding: 'utf8',
    env: { ...process.env, PLATFORM_DRY_RUN: '1', GITHUB_TOKEN: 'secret-token-value', ...env },
  });
}

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'bp-ci-local-'));
  mkdirSync(join(repo, '.github', 'workflows'), { recursive: true });
});

afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe('ci-local.sh', () => {
  it('asks for a repo directory', () => {
    const result = ciLocal([]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('usage: make ci-local REPO=<path to a repo>');
  });

  it('refuses a directory without workflows', () => {
    const result = ciLocal([join(repo, 'missing')]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('has no .github/workflows');
  });

  it('runs every workflow that starts on a pull request, in Ubuntu 24.04', () => {
    workflow('ci.yml', '  pull_request:\n  push:');
    workflow('gitleaks.yml', '  pull_request:');
    const result = ciLocal([repo]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('ci.yml');
    expect(result.stdout).toContain('gitleaks.yml');
    expect(result.stdout).toContain('-P ubuntu-latest=catthehacker/ubuntu:act-24.04');
  });

  it('skips reusable and scheduled-only workflows', () => {
    workflow('service-ci.yml', '  workflow_call:');
    workflow('nightly.yml', "  schedule:\n    - cron: '0 1 * * *'");
    const result = ciLocal([repo]);
    expect(result.stdout).not.toContain('service-ci.yml');
    expect(result.stdout).not.toContain('nightly.yml');
    expect(result.stderr).toContain('no workflow starts on a pull request');
    expect(result.status).toBe(1);
  });

  it('uses the local bp-platform for the reusable workflow and the dev base', () => {
    workflow('ci.yml', '  pull_request:');
    const result = ciLocal([repo]);
    expect(result.stdout).toContain('--local-repository mizuthethird-arch/bp-platform@dev=');
    expect(result.stdout).toMatch(/-e \S+event\.json/);
  });

  it('caps Docker memory at 8 GB and runs one job at a time', () => {
    workflow('ci.yml', '  pull_request:');
    const result = ciLocal([repo]);
    expect(result.stdout).toContain('--container-options --memory=8g');
    expect(result.stdout).toContain('--concurrent-jobs 1');
  });

  it('passes the token by name and never prints its value', () => {
    workflow('ci.yml', '  pull_request:');
    const result = ciLocal([repo]);
    expect(result.stdout).toContain('--secret GITHUB_TOKEN');
    expect(result.stdout).not.toContain('secret-token-value');
    expect(result.stderr).not.toContain('secret-token-value');
  });

  it('fails when there is no token and gh is not signed in', () => {
    workflow('ci.yml', '  pull_request:');
    const narrowPath = 'PATH=/nonexistent:/usr/bin:/bin exec bash scripts/ci-local.sh "$1"';
    const result = spawnSync('bash', ['-c', narrowPath, 'ci-local', repo], {
      encoding: 'utf8',
      env: { ...process.env, GITHUB_TOKEN: '', PLATFORM_DRY_RUN: '' },
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/GITHUB_TOKEN|act|docker/);
  });

  it('is wired to make ci-local', () => {
    expect(readFileSync('Makefile', 'utf8')).toMatch(/^ci-local:\r?\n\tbash scripts\/ci-local\.sh \$\(REPO\)\r?$/m);
  });
});
