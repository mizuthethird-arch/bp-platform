import { serviceToken } from './call-job.ts';

type Options = {
  identityUrl: string;
  fiscalUrl: string;
  clientId: string;
  clientSecret: string;
  fetch?: typeof fetch;
};

type Chain = { valid: boolean; record_count: number; broken_at: string | null };

/** Asks fiscal to check the whole Veri*factu chain. */
export async function verifyChain(options: Options): Promise<Chain> {
  const token = await serviceToken('fiscal.verify', options);
  const response = await (options.fetch ?? fetch)(`${options.fiscalUrl}/internal/chain/verify`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error(`verify-chain failed: ${response.status}`);
  return (await response.json()) as Chain;
}
