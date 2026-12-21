import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { buildApp } from '../src/adapters/http/app.ts';

export const SECRET = 'test-secret';
export type Hook = { signature: string; body: string };

const listen = (server: Server) =>
  new Promise<string>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`));
  });

/** A webhook receiver that records what it gets and answers with the status set by the test. */
export async function startReceiver() {
  const hooks: Hook[] = [];
  const state = { status: 200 };
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      hooks.push({ signature: String(req.headers['x-sim-signature']), body });
      res.statusCode = state.status;
      res.end();
    });
  });
  const url = await listen(server);
  return { url, hooks, state, close: () => server.close() };
}

/** Starts payments-sim on a free port. Without a webhook url it sends nothing. */
export async function startSim(webhookUrl?: string) {
  const server = buildApp({ publicUrl: 'https://pay.test', webhookSecret: SECRET, webhookUrl }).listen(0, '127.0.0.1');
  const base = await new Promise<string>((resolve) =>
    server.on('listening', () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)),
  );
  const post = (path: string, body?: unknown, headers: Record<string, string> = {}) =>
    fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const create = async (extra: Record<string, unknown> = {}) => {
    const response = await post('/v1/checkout-sessions', { amount_cents: 1250, currency: 'EUR', ...extra });
    return (await response.json()) as { id: string; url: string; status: string };
  };
  const form = (path: string, fields: Record<string, string>) =>
    fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields).toString(),
    });
  return { base, post, form, create, get: (path: string) => fetch(`${base}${path}`), close: () => server.close() };
}

export const parts = (signature: string) => {
  const [t, v1] = signature.split(',').map((part) => part.split('=')[1]);
  return { t: String(t), v1 };
};

export const isSignedBy = (sample: Hook) => {
  const { t, v1 } = parts(sample.signature);
  return createHmac('sha256', SECRET).update(`${t}.${sample.body}`).digest('hex') === v1;
};
