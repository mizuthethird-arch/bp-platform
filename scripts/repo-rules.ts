export type RepoKind = 'service' | 'frontend' | 'monolith' | 'platform' | 'none';

export const OWNER = 'mizuthethird-arch';

/** Repos that get the rules. A repo with kind none has no CI yet, so it requires no check until it has one. */
export const REPOS: { name: string; kind: RepoKind }[] = [
  { name: 'bp-platform', kind: 'platform' },
  { name: 'bp-shared', kind: 'none' },
  { name: 'bp-service-template', kind: 'service' },
  { name: 'dashboard-backend-bar-praza-project', kind: 'monolith' },
  { name: 'dashboard-frontend-bar-praza-project', kind: 'frontend' },
  { name: 'bp-public-pwa', kind: 'none' },
];

export const repoSettings = {
  allow_squash_merge: true,
  allow_merge_commit: false,
  allow_rebase_merge: false,
  delete_branch_on_merge: true,
};

const checks: Record<RepoKind, string[]> = {
  service: ['service-ci / check', 'service-ci / contract', 'service-ci / image'],
  frontend: ['verify'],
  monolith: ['lint · typecheck · coverage · build · format · audit'],
  platform: ['gitleaks'],
  none: [],
};

/** The status checks a repo of this kind must pass before a pull request merges. */
export function checksFor(kind: RepoKind): string[] {
  return checks[kind];
}

/** The GitHub ruleset for main and dev: squash only, linear history, no force-push, no deletion and the given required checks. */
export function buildRuleset(name: string, requiredChecks: string[]) {
  const rules: { type: string; parameters?: object }[] = [
    { type: 'deletion' },
    { type: 'non_fast_forward' },
    { type: 'required_linear_history' },
    {
      type: 'pull_request',
      parameters: {
        required_approving_review_count: 0,
        dismiss_stale_reviews_on_push: false,
        require_code_owner_review: false,
        require_last_push_approval: false,
        required_review_thread_resolution: false,
        allowed_merge_methods: ['squash'],
      },
    },
  ];
  if (requiredChecks.length > 0) {
    rules.push({
      type: 'required_status_checks',
      parameters: {
        strict_required_status_checks_policy: true,
        required_status_checks: requiredChecks.map((context) => ({ context })),
      },
    });
  }
  return {
    name,
    target: 'branch',
    enforcement: 'active',
    conditions: { ref_name: { include: ['refs/heads/main', 'refs/heads/dev'], exclude: [] } },
    rules,
  };
}

/** What to send to GitHub for one repo: the merge settings and the ruleset. */
export function repoPlan(name: string, kind: RepoKind) {
  return {
    repo: `${OWNER}/${name}`,
    settings: repoSettings,
    ruleset: buildRuleset('main-and-dev', checksFor(kind)),
  };
}
