import { readFileSync } from 'node:fs';
import { closeBusinessDay } from './close-business-day.ts';

const result = await closeBusinessDay({
  identityUrl: process.env.IDENTITY_URL ?? 'http://identity:3000',
  opsUrl: process.env.OPS_URL ?? 'http://ops:3000',
  clientId: process.env.CLIENT_ID ?? 'scheduler',
  clientSecret: readFileSync(process.env.CLIENT_SECRET_FILE ?? '/run/secrets/client_secret', 'utf8').trim(),
});
console.log(JSON.stringify({ job: 'close-business-day', at: new Date().toISOString(), ...result }));
