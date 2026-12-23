import { callJson } from './http.ts';

const base = () => process.env.WIREMOCK_URL ?? 'http://127.0.0.1:8081';

export interface ReceivedRequest {
  method: string;
  url: string;
  body: string;
  headers: Record<string, string>;
}

interface Journal {
  requests: { request: ReceivedRequest }[];
}

/** The requests WireMock received for one provider, such as "sms-whatsapp", oldest first. Every stub path starts with the provider id. */
export async function requestsReceived(provider: string): Promise<ReceivedRequest[]> {
  const journal = await callJson<Journal>(`${base()}/__admin/requests`);
  return journal.requests
    .map((entry) => entry.request)
    .filter((request) => request.url.startsWith(`/${provider}/`))
    .reverse();
}

/** Empties the request journal between tests. */
export async function clearRequests(): Promise<void> {
  await callJson(`${base()}/__admin/requests`, { method: 'DELETE' });
}
