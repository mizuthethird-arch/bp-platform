import { runAndReport } from './call-job.ts';

type Options = {
  identityUrl: string;
  catalogUrl: string;
  opsUrl: string;
  clientId: string;
  clientSecret: string;
  fetch?: typeof fetch;
};

/** Asks catalog to delete the photos that were uploaded but never confirmed, and tells ops how it went. */
export function cleanupUnconfirmedPhotos(options: Options): Promise<{ status: number; body: unknown }> {
  return runAndReport('cleanup-unconfirmed-photos', { ...options, serviceUrl: options.catalogUrl });
}
