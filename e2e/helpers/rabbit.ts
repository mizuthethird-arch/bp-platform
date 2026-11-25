import { callJson } from './http.ts';

const base = () => process.env.RABBITMQ_API_URL ?? 'http://127.0.0.1:15672';
const authorization = `Basic ${Buffer.from('guest:guest').toString('base64')}`;

export interface PublishedEvent {
  id: string;
  type: string;
  occurred_at: string;
  producer: string;
  venue_id: string;
  data: object;
}

/** Publishes an event envelope to bp.events through the RabbitMQ management API, the way a service relay does (routing key = type, message_id = id). */
export async function publishEvent(event: PublishedEvent): Promise<void> {
  const answer = await callJson<{ routed: boolean }>(`${base()}/api/exchanges/bp/bp.events/publish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: authorization },
    body: JSON.stringify({
      routing_key: event.type,
      payload: JSON.stringify(event),
      payload_encoding: 'string',
      properties: { message_id: event.id, delivery_mode: 2, content_type: 'application/json' },
    }),
  });
  if (!answer.routed) throw new Error(`No queue is bound to ${event.type}`);
}
