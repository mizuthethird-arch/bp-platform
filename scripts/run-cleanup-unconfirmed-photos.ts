import { readFileSync } from 'node:fs';
import { cleanupUnconfirmedPhotos } from './cleanup-unconfirmed-photos.ts';

const result = await cleanupUnconfirmedPhotos({
  identityUrl: process.env.IDENTITY_URL ?? 'http://identity:3000',
  catalogUrl: process.env.CATALOG_URL ?? 'http://catalog:3000',
  opsUrl: process.env.OPS_URL ?? 'http://ops:3000',
  clientId: process.env.CLIENT_ID ?? 'scheduler',
  clientSecret: readFileSync(process.env.CLIENT_SECRET_FILE ?? '/run/secrets/client_secret', 'utf8').trim(),
});
console.log(JSON.stringify({ job: 'cleanup-unconfirmed-photos', at: new Date().toISOString(), ...result }));
