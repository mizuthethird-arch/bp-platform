import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

let root = '';

/** Fakes docker and pnpm: Trivy fails for the images named in BAD, and the audit for the folders named in BAD. */
const DOCKER = `#!/bin/sh
case "$*" in
  *"config --images"*) printf 'mysql:8.4\\nbp-platform-gateway\\n' ;;
  *trivy*) for bad in $BAD; do case "$*" in *"$bad") exit 1 ;; esac; done ;;
  *syft*) echo '{}' ;;
esac
`;
const PNPM = `#!/bin/sh
for bad in $BAD; do [ "$(basename "$PWD")" != "$bad" ] || exit 1; done
`;
const SERVICES = /^SERVICES="(.+)"$/m.exec(readFileSync('scripts/scan.sh', 'utf8'))?.[1]?.split(' ') ?? [];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'bp-scan-'));
  for (const dir of ['platform/scripts', 'platform/security', 'bin', 'bp-public-pwa', ...SERVICES.map((name) => `bp-${name}`)]) mkdirSync(join(root, dir), { recursive: true });
  for (const mock of ['payments-sim', 'push-sink', 'printer-sim']) mkdirSync(join(root, 'platform/mocks', mock), { recursive: true });
  cpSync('scripts/scan.sh', join(root, 'platform/scripts/scan.sh'));
  for (const [name, text] of [['docker', DOCKER], ['pnpm', PNPM]] as const) {
    writeFileSync(join(root, 'bin', name), text);
    chmodSync(join(root, 'bin', name), 0o755);
  }
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

function scan({ bad = '', accepted = '' } = {}) {
  writeFileSync(join(root, 'platform/security/accepted-images.txt'), accepted);
  const { status } = spawnSync('bash', [join(root, 'platform/scripts/scan.sh')], {
    encoding: 'utf8',
    env: { ...process.env, BAD: bad, BP_REPOS_DIR: '..', PATH: `${join(root, 'bin')}${delimiter}${process.env.PATH}` },
  });
  return { status, report: readFileSync(join(root, 'platform/e2e/artifacts/scan.md'), 'utf8') };
}

describe('make scan', { timeout: 120_000 }, () => {
  it('passes when nothing is found, and writes an SBOM for every service and outside image', () => {
    const { status, report } = scan();
    expect(status).toBe(0);
    for (const name of SERVICES) {
      expect(report).toContain(`| ${name} | Trivy | pass |`);
      expect(readFileSync(join(root, `platform/security/sbom/${name}.spdx.json`), 'utf8')).toContain('{}');
    }
    expect(report).toContain('| mysql-8.4 | Trivy | pass |');
  });

  it('fails on a service image and on a package audit', () => {
    expect(scan({ bad: 'bp-scan-identity' })).toMatchObject({ status: 1, report: expect.stringContaining('| identity | Trivy | fail |') });
    expect(scan({ bad: 'bp-venue' })).toMatchObject({ status: 1, report: expect.stringContaining('| bp-venue | pnpm audit | fail |') });
  });

  it('accepts a listed outside image only until its review date', () => {
    expect(scan({ bad: 'mysql:8.4', accepted: 'mysql:8.4 2999-01-01 why\n' })).toMatchObject({ status: 0, report: expect.stringContaining('| mysql-8.4 | Trivy | accepted |') });
    expect(scan({ bad: 'mysql:8.4', accepted: 'mysql:8.4 2020-01-01 why\n' }).status).toBe(1);
    expect(scan({ bad: 'mysql:8.4' }).status).toBe(1);
  });
});

describe('the accepted images', () => {
  const lines = readFileSync('security/accepted-images.txt', 'utf8').split(/\r?\n/).filter(Boolean);
  const accepted = lines.map((line) => line.split(' ')[0]);

  it('are outside images with a review date and a reason, never our own', () => {
    for (const line of lines) expect(line).toMatch(/^(?!bp-)\S+ \d{4}-\d{2}-\d{2} \S+/);
  });

  it('are all used by a service of compose.yaml', () => {
    const { services } = parse(readFileSync('compose.yaml', 'utf8')) as { services: Record<string, { image?: string }> };
    const used = Object.values(services).map(({ image }) => image?.split('@')[0]);
    for (const image of accepted) expect(used).toContain(image);
  });

  it('do not include ClickHouse', () => {
    expect(accepted.filter((image) => image?.includes('clickhouse'))).toEqual([]);
  });
});
