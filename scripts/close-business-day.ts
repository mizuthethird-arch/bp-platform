type Options = {
  identityUrl: string;
  opsUrl: string;
  clientId: string;
  clientSecret: string;
  fetch?: typeof fetch;
};

/**
 * Gets a service token with the jobs.run scope from identity and asks ops to close the previous Madrid business day.
 * Throws when either call fails, so supercronic logs the run as failed.
 */
export async function closeBusinessDay(options: Options): Promise<{ status: number; body: unknown }> {
  const call = options.fetch ?? fetch;
  const tokenResponse = await call(`${options.identityUrl}/internal/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: options.clientId,
      client_secret: options.clientSecret,
      scope: 'jobs.run',
    }).toString(),
  });
  if (!tokenResponse.ok) throw new Error(`identity token request failed: ${tokenResponse.status}`);
  const { access_token: token } = (await tokenResponse.json()) as { access_token: string };

  const response = await call(`${options.opsUrl}/internal/jobs/close-business-day`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error(`close-business-day failed: ${response.status}`);
  return { status: response.status, body: await response.json() };
}
