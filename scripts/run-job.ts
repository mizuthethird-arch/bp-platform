import { readFileSync } from 'node:fs';
import { callJob } from './call-job.ts';

const [service, job] = process.argv.slice(2);
if (!service || !job) throw new Error('usage: run-job.ts <service> <job>');

const result = await callJob(job, {
  identityUrl: process.env.IDENTITY_URL ?? 'http://identity:3000',
  serviceUrl: `http://${service}:3000`,
  clientId: process.env.CLIENT_ID ?? 'scheduler',
  clientSecret: readFileSync(process.env.CLIENT_SECRET_FILE ?? '/run/secrets/client_secret', 'utf8').trim(),
});
console.log(JSON.stringify({ job, at: new Date().toISOString(), ...result }));
