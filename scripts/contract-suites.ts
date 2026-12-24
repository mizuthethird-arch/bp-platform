export interface ContractSuite {
  mock: string;
  repo: string;
  files: string[];
}

export interface FileResult {
  passed: number;
  failed: number;
}

const contract = (mock: string, repo: string, name = mock): ContractSuite => ({ mock, repo, files: [`test/contract/${name}.contract.test.ts`] });

/** The tests that hold the adapter of each provider to its contract, by mock id of docs/providers.md. */
export const CONTRACT_SUITES: ContractSuite[] = [
  { mock: 'mail', repo: 'bp-notify', files: ['test/mail-contract.test.ts'] },
  { mock: 's3', repo: 'bp-catalog', files: ['test/storage.seaweedfs.test.ts'] },
  { mock: 'oauth-google', repo: 'bp-identity', files: ['test/auth/google-oidc.test.ts', 'test/auth/google-oidc-hardening.test.ts'] },
  { mock: 'sms-whatsapp', repo: 'bp-notify', files: ['test/contract/sms.contract.test.ts', 'test/contract/whatsapp.contract.test.ts'] },
  contract('aeat', 'bp-fiscal'),
  { mock: 'accounting', repo: 'bp-fiscal', files: ['test/unit/accounting-http.test.ts'] },
  contract('aggregators', 'bp-channels'),
  contract('google-business', 'bp-venue'),
  contract('instagram', 'bp-content'),
  contract('weather', 'bp-intel'),
  contract('fixtures', 'bp-intel'),
  contract('ocr', 'bp-procurement'),
  contract('claude-api', 'bp-intel', 'claude'),
  { mock: 'payments-sim', repo: 'bp-payments', files: ['test/unit/payments-sim.test.ts'] },
  { mock: 'webpush', repo: 'bp-notify', files: ['test/web-push-sender.test.ts'] },
  { mock: 'printer-sim', repo: 'bp-hardware', files: ['test/bridge-printer.test.ts'] },
];

export function filesByRepo(suites: ContractSuite[]): Record<string, string[]> {
  const repos: Record<string, string[]> = {};
  for (const { repo, files } of suites) repos[repo] = [...new Set([...(repos[repo] ?? []), ...files])];
  return repos;
}

/** One row per mock id. A file that did not run, or ran no test, counts as a failure. */
export function contractReport(suites: ContractSuite[], results: Record<string, FileResult>): { markdown: string; ok: boolean } {
  const rows = suites.map(({ mock, repo, files }) => {
    const ran = files.map((file) => results[`${repo}/${file}`] ?? { passed: 0, failed: 1 });
    const ok = ran.every((result) => result.failed === 0 && result.passed > 0);
    const passed = ran.reduce((sum, result) => sum + result.passed, 0);
    return { ok, line: `| ${mock} | ${repo} | ${files.join(', ')} | ${passed} | ${ok ? 'pass' : 'FAIL'} |` };
  });
  const markdown = ['| Mock id | Repo | Suite | Tests | Result |', '| --- | --- | --- | --- | --- |', ...rows.map((row) => row.line), ''].join('\n');
  return { markdown, ok: rows.every((row) => row.ok) };
}
