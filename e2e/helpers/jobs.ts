import { readFileSync } from 'node:fs';
import { callJob, serviceToken } from '../../scripts/call-job.ts';

const scheduler = () => ({
  identityUrl: 'http://identity:3000',
  clientId: 'scheduler',
  clientSecret: readFileSync('secrets/service_client_secret_scheduler.txt', 'utf8').trim(),
});

/** Runs a nightly job of a service now, as the scheduler does. */
export const runJob = async (service: string, job: string): Promise<Record<string, unknown>> => {
  const { body } = await callJob(job, { ...scheduler(), serviceUrl: `http://${service}:3000` });
  return body as Record<string, unknown>;
};

/** Tells ops that a nightly job ran just now, as the scheduler does. Answers the status of ops. */
export const reportRun = async (name: string, status: 'done' | 'failed'): Promise<number> => {
  const token = await serviceToken('jobs.run', scheduler());
  const at = new Date().toISOString();
  const response = await fetch(`${process.env.OPS_URL ?? 'http://ops:3000'}/internal/job-runs`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ name, status, started_at: at, finished_at: at }),
  });
  return response.status;
};
