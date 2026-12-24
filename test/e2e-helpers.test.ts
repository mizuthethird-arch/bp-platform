import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { callJson } from '../e2e/helpers/http.ts';
import { clearMailbox, latestMailTo, mailsTo, readSignInCode } from '../e2e/helpers/mailpit.ts';
import { printedTickets, clearTickets, setPrinterState } from '../e2e/helpers/printer-sim.ts';
import { capturedPushes, clearPushes } from '../e2e/helpers/push-sink.ts';
import { publishEvent } from '../e2e/helpers/rabbit.ts';
import { clearRequests, requestsReceived } from '../e2e/helpers/wiremock.ts';

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

let server: Server;
let handler: Handler = () => undefined;
let seen: string[] = [];
let url = '';

const json = (res: ServerResponse, body: unknown, status = 200) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

beforeAll(async () => {
  server = createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    handler(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.MAILPIT_URL = url;
  process.env.WIREMOCK_URL = url;
  process.env.PUSH_SINK_URL = url;
  process.env.PRINTER_SIM_URL = url;
  process.env.RABBITMQ_API_URL = url;
});

afterAll(() => {
  server.close();
  delete process.env.MAILPIT_URL;
  delete process.env.WIREMOCK_URL;
  delete process.env.PUSH_SINK_URL;
  delete process.env.PRINTER_SIM_URL;
  delete process.env.RABBITMQ_API_URL;
});

beforeEach(() => {
  seen = [];
  handler = (_req, res) => json(res, {});
});

describe('callJson', () => {
  it('returns the parsed body', async () => {
    handler = (_req, res) => json(res, { ok: true });
    expect(await callJson(url)).toEqual({ ok: true });
  });

  it('returns undefined for an empty body', async () => {
    handler = (_req, res) => res.writeHead(204).end();
    expect(await callJson(url, { method: 'DELETE' })).toBeUndefined();
  });

  it('returns undefined for a plain-text body such as the "ok" of Mailpit', async () => {
    handler = (_req, res) => res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
    expect(await callJson(url, { method: 'DELETE' })).toBeUndefined();
  });

  it('throws with the method, url and status on an error answer', async () => {
    handler = (_req, res) => json(res, {}, 500);
    await expect(callJson(`${url}/x`)).rejects.toThrow(`GET ${url}/x answered 500`);
    await expect(callJson(`${url}/x`, { method: 'POST' })).rejects.toThrow(`POST ${url}/x answered 500`);
  });
});

describe('mailpit helper', () => {
  it('clears the mailbox', async () => {
    await clearMailbox();
    expect(seen).toEqual(['DELETE /api/v1/messages']);
  });

  it('reads the newest message text sent to the address', async () => {
    handler = (req, res) => {
      if (req.url?.startsWith('/api/v1/search')) json(res, { messages: [{ ID: 'm1' }] });
      else json(res, { Text: 'hello' });
    };
    expect(await latestMailTo('owner@barpraza.test')).toBe('hello');
    expect(seen[0]).toBe('GET /api/v1/search?query=to%3Aowner%40barpraza.test');
    expect(seen[1]).toBe('GET /api/v1/message/m1');
  });

  it('reads every message sent to the address', async () => {
    handler = (req, res) => {
      if (req.url?.startsWith('/api/v1/search')) json(res, { messages: [{ ID: 'm2' }, { ID: 'm1' }] });
      else json(res, { Text: `text of ${req.url?.split('/').at(-1)}` });
    };
    expect(await mailsTo('owner@barpraza.test')).toEqual(['text of m2', 'text of m1']);
  });

  it('waits until a message arrives', async () => {
    let calls = 0;
    handler = (req, res) => {
      if (!req.url?.startsWith('/api/v1/search')) return json(res, { Text: 'late' });
      calls += 1;
      json(res, { messages: calls < 2 ? [] : [{ ID: 'm1' }] });
    };
    expect(await latestMailTo('a@b.test')).toBe('late');
  });

  it('throws when no message arrives in time', async () => {
    handler = (_req, res) => json(res, { messages: [] });
    await expect(latestMailTo('a@b.test', 300)).rejects.toThrow('No mail to a@b.test reached Mailpit within 300 ms');
  });

  it('reads the six digits of the sign-in code', async () => {
    handler = (req, res) => {
      if (req.url?.startsWith('/api/v1/search')) json(res, { messages: [{ ID: 'm1' }] });
      else json(res, { Text: 'Tu código: 123 456' });
    };
    expect(await readSignInCode('a@b.test')).toBe('123456');
  });

  it('throws when the mail has no code', async () => {
    handler = (req, res) => {
      if (req.url?.startsWith('/api/v1/search')) json(res, { messages: [{ ID: 'm1' }] });
      else json(res, { Text: 'no digits here' });
    };
    await expect(readSignInCode('a@b.test', 300)).rejects.toThrow('The mail has no six-digit code');
  });
});

describe('wiremock helper', () => {
  it('returns the provider requests oldest first', async () => {
    handler = (_req, res) =>
      json(res, {
        requests: [
          { request: { method: 'POST', url: '/sms-whatsapp/twilio/second', body: 'b' } },
          { request: { method: 'GET', url: '/aeat/x', body: '' } },
          { request: { method: 'POST', url: '/sms-whatsapp/twilio/first', body: 'a' } },
        ],
      });
    const found = await requestsReceived('sms-whatsapp');
    expect(found.map((request) => request.url)).toEqual(['/sms-whatsapp/twilio/first', '/sms-whatsapp/twilio/second']);
  });

  it('clears the journal', async () => {
    await clearRequests();
    expect(seen).toEqual(['DELETE /__admin/requests']);
  });
});

describe('push-sink helper', () => {
  it('lists every captured push', async () => {
    handler = (_req, res) => json(res, [{ id: 'p1' }]);
    expect(await capturedPushes()).toEqual([{ id: 'p1' }]);
    expect(seen).toEqual(['GET /captured']);
  });

  it('filters by subscription', async () => {
    await capturedPushes('s 1');
    expect(seen).toEqual(['GET /captured?subscription_id=s%201']);
  });

  it('clears the pushes', async () => {
    await clearPushes();
    expect(seen).toEqual(['DELETE /captured']);
  });
});

describe('printer-sim helper', () => {
  it('lists every printed ticket', async () => {
    handler = (_req, res) => json(res, [{ id: 't1' }]);
    expect(await printedTickets()).toEqual([{ id: 't1' }]);
    expect(seen).toEqual(['GET /jobs']);
  });

  it('filters by printer', async () => {
    await printedTickets('kitchen');
    expect(seen).toEqual(['GET /jobs?printer=kitchen']);
  });

  it('clears the tickets', async () => {
    await clearTickets();
    expect(seen).toEqual(['DELETE /jobs']);
  });

  it('changes the state of a printer', async () => {
    let body = '';
    handler = (req, res) => {
      req.on('data', (chunk: Buffer) => (body += chunk.toString()));
      req.on('end', () => json(res, {}));
    };
    await setPrinterState('kitchen', 'paper_out');
    expect(seen).toEqual(['POST /printers/kitchen/state']);
    expect(JSON.parse(body)).toEqual({ state: 'paper_out' });
  });
});

describe('rabbit helper', () => {
  const event = {
    id: '0b8f9d4e-5a52-4f0e-9c52-0f4f5f0a1b2c',
    type: 'audit.entry',
    occurred_at: '2026-11-23T10:00:00.000Z',
    producer: 'venue',
    venue_id: 'bar-praza',
    data: { action: 'venue.pause' },
  };

  it('publishes the envelope to bp.events with the type as routing key and the id as message_id, as guest', async () => {
    let received = { url: '', authorization: '', body: {} as Record<string, unknown> };
    handler = (req, res) => {
      let text = '';
      req.on('data', (chunk) => (text += chunk));
      req.on('end', () => {
        received = { url: req.url ?? '', authorization: String(req.headers.authorization), body: JSON.parse(text) };
        json(res, { routed: true });
      });
    };
    await publishEvent(event);
    expect(received.url).toBe('/api/exchanges/bp/bp.events/publish');
    expect(received.authorization).toBe(`Basic ${Buffer.from('guest:guest').toString('base64')}`);
    expect(received.body).toMatchObject({
      routing_key: 'audit.entry',
      payload_encoding: 'string',
      properties: { message_id: event.id, delivery_mode: 2 },
    });
    expect(JSON.parse(String(received.body.payload))).toEqual(event);
  });

  it('throws when no queue is bound to the routing key', async () => {
    handler = (_req, res) => json(res, { routed: false });
    await expect(publishEvent(event)).rejects.toThrow('No queue is bound to audit.entry');
  });
});

describe('default addresses', () => {
  it('use the host ports of the mocks when no variable is set', async () => {
    const saved = { ...process.env };
    for (const name of ['MAILPIT_URL', 'WIREMOCK_URL', 'PUSH_SINK_URL', 'PRINTER_SIM_URL', 'RABBITMQ_API_URL']) delete process.env[name];
    const called: string[] = [];
    vi.stubGlobal('fetch', async (input: string) => {
      called.push(input);
      return new Response('{"requests":[]}');
    });
    try {
      await clearMailbox();
      await clearRequests();
      await clearPushes();
      await clearTickets();
      await publishEvent({ id: 'x', type: 'audit.entry', occurred_at: 'x', producer: 'x', venue_id: 'x', data: {} }).catch(() => undefined);
      expect(called).toEqual([
        'http://127.0.0.1:8025/api/v1/messages',
        'http://127.0.0.1:8081/__admin/requests',
        'http://127.0.0.1:4030/captured',
        'http://127.0.0.1:4020/jobs',
        'http://127.0.0.1:15672/api/exchanges/bp/bp.events/publish',
      ]);
    } finally {
      vi.unstubAllGlobals();
      Object.assign(process.env, saved);
    }
  });
});
