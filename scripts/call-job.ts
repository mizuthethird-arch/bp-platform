type Options = {
  identityUrl: string;
  clientId: string;
  clientSecret: string;
  fetch?: typeof fetch;
};

/** Gets a service token with one scope from identity. */
export async function serviceToken(scope: string, options: Options): Promise<string> {
  const call = options.fetch ?? fetch;
  const response = await call(`${options.identityUrl}/internal/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: options.clientId,
      client_secret: options.clientSecret,
      scope,
    }).toString(),
  });
  if (!response.ok) throw new Error(`identity token request failed: ${response.status}`);
  return ((await response.json()) as { access_token: string }).access_token;
}

/**
 * Gets a jobs.run service token from identity and posts the named job to the service.
 * Throws when either call fails, so supercronic logs the run as failed.
 */
export async function callJob(
  jobName: string,
  options: Options & { serviceUrl: string },
): Promise<{ status: number; body: unknown }> {
  const call = options.fetch ?? fetch;
  const token = await serviceToken('jobs.run', options);
  const response = await call(`${options.serviceUrl}/internal/jobs/${jobName}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error(`${jobName} failed: ${response.status}`);
  return { status: response.status, body: await response.json() };
}
