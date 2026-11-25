import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const script = readFileSync('scripts/ci/seed-verdaccio.sh', 'utf8');

describe('seed-verdaccio.sh', () => {
  it('clones bp-shared in full, because a partial clone fetches later without the token', () => {
    expect(script).toContain('clone --quiet https://github.com/mizuthethird-arch/bp-shared.git');
    expect(script).not.toContain('--filter=blob');
  });

  it('sets the variables bp-shared/.npmrc reads, so publish has a registry URL', () => {
    expect(script).toContain('export NPM_REGISTRY="$registry"');
    expect(script).toContain('export NPM_REGISTRY_HOST=127.0.0.1:4873');
    expect(script).toContain('export NPM_TOKEN="$token"');
  });

  it('can run twice in one job: a new user each run and no second publish of a version', () => {
    expect(script).toContain('org.couchdb.user:ci-$$');
    expect(script).toContain('npm view "$pin" version --registry "$registry"');
  });

  it('publishes only the pinned package from its own tag, never its siblings at that commit', () => {
    expect(script).toContain('name="${pin%@*}"');
    expect(script).toContain('pnpm --filter "$name" publish');
    expect(script).not.toContain('--filter "./packages/*" publish');
  });

  it('reads every @barpraza version from the lockfile, so dependencies of a pin are published too', () => {
    expect(script).toContain('pnpm-lock.yaml');
    expect(script).not.toContain('package.json');
  });

  it('cleans the checkout before each build, so no dist file of another version lands in the tarball', () => {
    expect(script).toMatch(/git checkout --quiet "\$pin"\s+git clean -fdxq/);
  });
});
