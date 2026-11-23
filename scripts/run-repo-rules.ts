import { execFileSync } from 'node:child_process';
import { REPOS, repoPlan } from './repo-rules.ts';

const apply = process.argv.includes('--apply');

for (const { name, kind } of REPOS) {
  const plan = repoPlan(name, kind);
  console.log(`${plan.repo}: squash only, ruleset with ${plan.ruleset.rules.length} rules`);
  if (!apply) continue;
  const gh = (args: string[], body: object) =>
    execFileSync('gh', ['api', '--input', '-', ...args], { input: JSON.stringify(body), stdio: ['pipe', 'inherit', 'inherit'] });
  gh(['-X', 'PATCH', `repos/${plan.repo}`], plan.settings);
  gh(['-X', 'POST', `repos/${plan.repo}/rulesets`], plan.ruleset);
}
if (!apply) console.log('Dry run. Add --apply to change the repos on GitHub.');
