import { readFileSync } from 'node:fs';
import { verifyChain } from './verify-chain.ts';

const chain = await verifyChain({
  identityUrl: process.env.IDENTITY_URL ?? 'http://identity:3000',
  fiscalUrl: process.env.FISCAL_URL ?? 'http://fiscal:3000',
  clientId: process.env.CLIENT_ID ?? 'scheduler',
  clientSecret: readFileSync(process.env.CLIENT_SECRET_FILE ?? '/run/secrets/client_secret', 'utf8').trim(),
});
console.log(JSON.stringify({ job: 'verify-chain', at: new Date().toISOString(), ...chain }));
if (!chain.valid) process.exitCode = 1;
