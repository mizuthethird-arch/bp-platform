import { describe, expect, it } from 'vitest';
import { buildRuleset, repoSettings, checksFor, repoPlan, REPOS } from '../scripts/repo-rules.ts';

describe('buildRuleset', () => {
  const ruleset = buildRuleset('main-and-dev', ['service-ci / check']);
  const rule = (type: string) => ruleset.rules.find((r) => r.type === type);

  it('targets main and dev and is active', () => {
    expect(ruleset.target).toBe('branch');
    expect(ruleset.enforcement).toBe('active');
    expect(ruleset.conditions.ref_name.include).toEqual(['refs/heads/main', 'refs/heads/dev']);
  });

  it('forbids deletion, force-push and merge commits', () => {
    expect(rule('deletion')).toBeDefined();
    expect(rule('non_fast_forward')).toBeDefined();
    expect(rule('required_linear_history')).toBeDefined();
  });

  it('allows only squash through a pull request', () => {
    expect(rule('pull_request')?.parameters).toMatchObject({ allowed_merge_methods: ['squash'] });
  });

  it('requires the given checks to pass', () => {
    expect(rule('required_status_checks')?.parameters).toMatchObject({
      required_status_checks: [{ context: 'service-ci / check' }],
    });
  });
});

describe('repoSettings', () => {
  it('allows only squash merges and deletes merged branches', () => {
    expect(repoSettings).toEqual({
      allow_squash_merge: true,
      allow_merge_commit: false,
      allow_rebase_merge: false,
      delete_branch_on_merge: true,
    });
  });
});

describe('checksFor', () => {
  it('uses the service gate for services and verify for frontends', () => {
    expect(checksFor('service')).toEqual(['service-ci / check', 'service-ci / contract', 'service-ci / image']);
    expect(checksFor('frontend')).toEqual(['verify']);
  });
});

describe('repoPlan', () => {
  it('lists the settings call and the ruleset call for one repo', () => {
    const plan = repoPlan('bp-shared', 'service');
    expect(plan.repo).toBe('mizuthethird-arch/bp-shared');
    expect(plan.settings).toEqual(repoSettings);
    expect(plan.ruleset.rules.length).toBeGreaterThan(0);
  });

  it('covers every repo of the platform once', () => {
    const names = REPOS.map((r) => r.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual(expect.arrayContaining(['bp-platform', 'bp-shared', 'bp-service-template']));
  });
});

describe('buildRuleset without checks', () => {
  it('adds no required status check rule for a repo that has no CI yet', () => {
    const ruleset = buildRuleset('main-and-dev', checksFor('none'));
    expect(ruleset.rules.map((r) => r.type)).not.toContain('required_status_checks');
  });
});
