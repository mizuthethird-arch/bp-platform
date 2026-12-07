import { callJob } from './call-job.ts';

type Options = {
  identityUrl: string;
  opsUrl: string;
  clientId: string;
  clientSecret: string;
  fetch?: typeof fetch;
};

/** Asks ops to close the previous Madrid business day. */
export function closeBusinessDay(options: Options): Promise<{ status: number; body: unknown }> {
  return callJob('close-business-day', { ...options, serviceUrl: options.opsUrl });
}
