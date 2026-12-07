import { callJob } from './call-job.ts';

type Options = {
  identityUrl: string;
  catalogUrl: string;
  clientId: string;
  clientSecret: string;
  fetch?: typeof fetch;
};

/** Asks catalog to delete the photos that were uploaded but never confirmed. */
export function cleanupUnconfirmedPhotos(options: Options): Promise<{ status: number; body: unknown }> {
  return callJob('cleanup-unconfirmed-photos', { ...options, serviceUrl: options.catalogUrl });
}
