import type { ContractSuite } from './contract-suites.ts';

export type Setting = { name: string; comment: string; services: string[] };
type Secret = { name: string; services: string[] };
type SecretMount = string | { source: string };
type Compose = { services: Record<string, { secrets?: SecretMount[] }>; secrets: Record<string, unknown> };
type Inputs = {
  envs: Record<string, string>;
  compose: Compose;
  providers: string;
  suites: ContractSuite[];
  adapters: Record<string, string[]>;
};

/** The variables of an env example with the comment above each one. */
export function readEnv(text: string): { name: string; comment: string }[] {
  const lines = text.split(/\r?\n/);
  return lines.flatMap((line, index) => {
    const name = /^([A-Z][A-Z0-9_]*)=/.exec(line)?.[1];
    if (!name) return [];
    return [{ name, comment: /^#\s*(.*)$/.exec(lines[index - 1] ?? '')?.[1] ?? '' }];
  });
}

/** Every variable once, with the services that read it. The first comment found explains it. */
export function settingsOf(envs: Record<string, string>): Setting[] {
  const settings = new Map<string, Setting>();
  for (const [service, text] of Object.entries(envs)) {
    for (const { name, comment } of readEnv(text)) {
      const setting = settings.get(name) ?? { name, comment, services: [] };
      if (!setting.services.includes(service)) setting.services.push(service);
      settings.set(name, setting);
    }
  }
  return [...settings.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Every secret file of the stack with the containers that mount it. */
export function secretsOf({ services, secrets }: Compose): Secret[] {
  const mounts = Object.entries(services).flatMap(([service, { secrets: own = [] }]) =>
    own.map((mount) => ({ service, name: typeof mount === 'string' ? mount : mount.source })),
  );
  return Object.keys(secrets)
    .sort()
    .map((name) => ({ name, services: mounts.filter((mount) => mount.name === name).map(({ service }) => service) }));
}

/** The rows of section 2 of docs/providers.md. */
export function providersOf(doc: string): { id: string; owner: string; port: string; mock: string; real: string; task: string }[] {
  const section = doc.split('## 2.')[1]?.split('## 3.')[0] ?? '';
  return [...section.matchAll(/^\| ([a-z][a-z0-9-]*) \| (.*) \|$/gm)].map(([, id, rest]) => {
    const [owner, port, , mock, real, , task] = String(rest).split(' | ') as [string, string, string, string, string, string, string];
    return { id: String(id), owner, port, mock, real, task };
  });
}

const table = (head: string[], rows: string[][]): string =>
  [head, head.map(() => '---'), ...rows].map((cells) => `| ${cells.join(' | ')} |`).join('\n');

const code = (text: string): string => `\`${text}\``;
const usedBy = (services: string[], total: number): string => (services.length === total ? 'every service' : services.join(', '));

/** The handover document: every setting, every secret and every simulated provider, with no value in it. */
export function handover({ envs, compose, providers, suites, adapters }: Inputs): string {
  const total = Object.keys(envs).length;
  const settings = settingsOf(envs).map(({ name, comment, services }) => [code(name), comment, usedBy(services, total)]);
  const secrets = secretsOf(compose).map(({ name, services }) => [code(name), services.join(', ') || 'no container']);
  const mocks = providersOf(providers).map(({ id, owner, port, mock, real, task }) => {
    const suite = suites.find((one) => one.mock === id);
    const files = suite ? suite.files.map((file) => code(`${suite.repo}/${file}`)).join(', ') : 'none';
    return [id, owner, port, (adapters[id] ?? []).map(code).join(', ') || 'none', mock, files, real, task];
  });
  return `# Handover of Part 1

What the team of Part 2 needs to move the system to the cloud: every setting, every secret and every simulated provider. This file has names and never values.

It is written by \`make handover\` from \`env/*.env.example\`, \`compose.yaml\`, \`docs/providers.md\` and \`scripts/contract-suites.ts\`. Do not edit it by hand: a test fails when it is not up to date.

## 1. Simulated providers

One row per mock. In Part 2 the switch of the provider changes from \`mock\` to \`real\`, and the real adapter has to pass the same contract suite.

${table(['Mock', 'Service', 'Port', 'Adapter', 'Runs as', 'Contract suite', 'Real provider', 'Task'], mocks)}

Three rows have no contract suite. \`npm-registry\` and \`secrets\` are not called by any service. \`stripe-mock\` has no adapter: online payments were built against \`payments-sim\`, so if Stripe is chosen, T346 writes its adapter and runs the suite of \`payments-sim\` on it.

### Run every contract suite

\`\`\`powershell
make contracts
\`\`\`

It runs the ${suites.length} suites with \`CONTRACT_TARGET=mock\`, needs Docker, the package registry that \`make up\` starts (\`verdaccio\`) and the repos of the services next to this one, and writes the result in \`e2e/artifacts\`. A suite that does not run counts as failed. The \`contracts\` job of the \`system\` workflow runs it every night.

## 2. Secrets

\`make secrets\` makes a new value for each one on every computer, in \`secrets/\`, which git ignores. In Part 2 they move to the secret store of the cloud (T344), with new values. More in \`docs/secrets.md\`.

${table(['Secret', 'Used by'], secrets)}

## 3. Settings

Names that end in \`_FILE\` hold the path of a secret of section 2, not its value. The example value of each setting is in \`env/<service>.env.example\`.

${table(['Setting', 'What it is', 'Used by'], settings)}
`;
}
