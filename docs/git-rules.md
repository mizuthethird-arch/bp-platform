# Git rules for every repo

Every repo (`bp-platform`, `bp-shared`, `bp-service-template`, each `bp-<service>`, both frontends) follows the same rules.

- Short branches `feature/Tnnn-slug` from `dev`, rebased on `dev`.
- Pull requests are squash merged, one commit per task with the key in the subject. A merge commit or a rebase merge is refused.
- `main` and `dev` accept no force-push and no deletion, keep a linear history, and need the CI checks to pass.
- A new service repo is created only from `bp-service-template`.

## Apply the rules to GitHub

`scripts/repo-rules.sh` sets squash-only merges, deletes merged branches and creates the ruleset on `main` and `dev` of every repo listed in `scripts/repo-rules.ts`. It needs `gh` signed in as the owner.

```bash
sh scripts/repo-rules.sh          # dry run, prints what it would do
sh scripts/repo-rules.sh --apply  # changes the repos on GitHub
```

Rulesets and required checks on a private repo need a GitHub Pro (or team) plan. Without it GitHub answers 403 and only the merge settings can be applied.

## Renovate

`renovate.json` in this repo is the shared preset: weekly grouped minor and patch updates to `dev`, security updates at any time, and the `@barpraza/*` packages grouped and read from Verdaccio. Every other repo extends it:

```json
{ "extends": ["github>mizuthethird-arch/bp-platform"] }
```

## Audit

CI runs `pnpm audit --audit-level moderate`. Fix an advisory with an upgrade, or a `pnpm.overrides` entry when the package is only a transitive dependency.
