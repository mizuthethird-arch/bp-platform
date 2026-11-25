import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const script = readFileSync('scripts/ci/seed-verdaccio.sh', 'utf8');

describe('seed-verdaccio.sh', () => {
  it('reads every @barpraza version from the lockfile, so dependencies of a pin are published too', () => {
    expect(script).toContain('pnpm-lock.yaml');
    expect(script).not.toContain('package.json');
  });

  it('downloads the exact tarball from the bp-shared release, because a rebuild is not byte-identical', () => {
    expect(script).toContain('gh release download "$pin" -R mizuthethird-arch/bp-shared');
    expect(script).not.toContain('pnpm -r build');
    expect(script).not.toContain('git clone');
  });

  it('publishes that tarball unchanged', () => {
    expect(script).toContain('npm publish "$tarball" --registry "$registry" --@barpraza:registry="$registry"');
  });

  it('can run twice in one job: a new user each run and no second publish of a version', () => {
    expect(script).toContain('org.couchdb.user:ci-$$');
    expect(script).toContain('curl -fs -o /dev/null "$registry/$(echo "${pin%@*}" | sed "s|/|%2f|")/${pin##*@}"');
  });

  it('reuses NPM_TOKEN when set, because the platform Verdaccio allows only its one publisher', () => {
    expect(script).toContain('token="${NPM_TOKEN:-}"');
    expect(script).toMatch(/if \[ -z "\$token" \]; then/);
  });
});
