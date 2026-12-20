import { callJson } from './http.ts';

const base = () => process.env.PUSH_SINK_URL ?? 'http://127.0.0.1:4030';

export interface CapturedPush {
  id: string;
  subscription_id: string;
  received_at: string;
  payload: string;
  ttl: number | null;
  topic: string | null;
  urgency: string | null;
  vapid_subject: string | null;
}

/** The pushes the sink accepted, oldest first, for one subscription or for all of them. */
export async function capturedPushes(subscriptionId?: string): Promise<CapturedPush[]> {
  const query = subscriptionId ? `?subscription_id=${encodeURIComponent(subscriptionId)}` : '';
  return callJson<CapturedPush[]>(`${base()}/captured${query}`);
}

/** Empties the captured pushes between tests. */
export async function clearPushes(): Promise<void> {
  await callJson(`${base()}/captured`, { method: 'DELETE' });
}

export interface SinkSubscription {
  id: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** Creates a test browser subscription on the sink. Its endpoint is what notify pushes to. */
export async function createSinkSubscription(): Promise<SinkSubscription> {
  return callJson<SinkSubscription>(`${base()}/subscriptions`, { method: 'POST' });
}
