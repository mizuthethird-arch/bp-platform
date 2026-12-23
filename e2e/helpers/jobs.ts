import { readFileSync } from 'node:fs';
import { callJob } from '../../scripts/call-job.ts';

/** Runs a nightly job of a service now, as the scheduler does. */
export const runJob = async (service: string, job: string): Promise<Record<string, unknown>> => {
  const { body } = await callJob(job, {
    identityUrl: 'http://identity:3000',
    serviceUrl: `http://${service}:3000`,
    clientId: 'scheduler',
    clientSecret: readFileSync('secrets/service_client_secret_scheduler.txt', 'utf8').trim(),
  });
  return body as Record<string, unknown>;
};
