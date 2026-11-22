import { randomUUID } from 'node:crypto';
import { AppError, createService } from '@barpraza/service-kit';
import type { Express, Request, Response } from 'express';
import { challengePage, checkoutPage, resultPage } from './pages.js';
import { buildEvent, buildSamples, deliver } from './signing.js';

const METHODS = ['card', 'bizum', 'apple_pay', 'google_pay'];
const MAX_AMOUNT_CENTS = 10_000_000;

type Session = {
  id: string;
  url: string;
  status: 'open' | 'paid' | 'failed';
  amount_cents: number;
  currency: 'EUR';
  method: string;
  return_url?: string;
  refunded_cents: number;
};
type Refund = { id: string; session_id: string; amount_cents: number; status: 'succeeded' };

export type PaymentsSimOptions = { publicUrl: string; webhookSecret: string; webhookUrl?: string };

function parseSession(body: Record<string, unknown>, publicUrl: string): Session {
  const { amount_cents, currency, method, return_url } = body;
  if (!Number.isInteger(amount_cents) || (amount_cents as number) < 1 || (amount_cents as number) > MAX_AMOUNT_CENTS) {
    throw new AppError('validation_error', 'amount_cents must be a whole number of cents above 0');
  }
  if (currency !== 'EUR') throw new AppError('validation_error', 'currency must be EUR');
  if (typeof method !== 'string' || !METHODS.includes(method)) {
    throw new AppError('validation_error', `method must be one of ${METHODS.join(', ')}`);
  }
  const session: Session = {
    id: `cs_${randomUUID()}`,
    url: '',
    status: 'open',
    amount_cents: amount_cents as number,
    currency,
    method,
    refunded_cents: 0,
  };
  session.url = `${publicUrl}/s/${session.id}`;
  if (return_url !== undefined) session.return_url = parseReturnUrl(return_url);
  return session;
}

function parseReturnUrl(value: unknown): string {
  try {
    const url = new URL(String(value));
    if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
  } catch {
    // falls through to the error below
  }
  throw new AppError('validation_error', 'return_url must be an http or https URL');
}

/**
 * Builds the payments simulator: sessions in memory, a hosted payment page, refunds and signed webhooks
 * sent to the configured url.
 */
export function buildApp(options: PaymentsSimOptions): Express {
  const sessions = new Map<string, Session>();
  const refunds = new Map<string, { status: number; refund: Refund }>();

  const find = (req: Request): Session => {
    const session = sessions.get(String(req.params.id));
    if (!session) throw new AppError('not_found', 'Session not found');
    return session;
  };

  const notify = async (type: string, data: Record<string, unknown>) => {
    if (options.webhookUrl) await deliver(options.webhookUrl, options.webhookSecret, buildEvent(type, data));
  };

  const settle = async (req: Request, res: Response, status: 'paid' | 'failed') => {
    const session = find(req);
    if (session.status !== 'open') throw new AppError('bad_request', `Session already ${session.status}`);
    session.status = status;
    const { id, amount_cents, currency, method } = session;
    await notify(status === 'paid' ? 'payment.succeeded' : 'payment.failed', {
      session_id: id,
      amount_cents,
      currency,
      method,
    });
    res.type('html').send(resultPage(session, status));
  };

  const createRefund = async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const key = req.header('idempotency-key');
    const first = key ? refunds.get(key) : undefined;
    if (first) return res.status(first.status).json(first.refund);

    const session = sessions.get(String(body.session_id));
    if (!session) throw new AppError('not_found', 'Session not found');
    if (session.status !== 'paid') throw new AppError('bad_request', 'Only a paid session can be refunded');
    const remaining = session.amount_cents - session.refunded_cents;
    const amount = body.amount_cents ?? remaining;
    if (!Number.isInteger(amount) || (amount as number) < 1 || (amount as number) > remaining) {
      throw new AppError('validation_error', `amount_cents must be a whole number between 1 and ${remaining}`);
    }

    session.refunded_cents += amount as number;
    const refund: Refund = {
      id: `re_${randomUUID()}`,
      session_id: session.id,
      amount_cents: amount as number,
      status: 'succeeded',
    };
    if (key) refunds.set(key, { status: 201, refund });
    await notify('refund.succeeded', {
      refund_id: refund.id,
      session_id: session.id,
      amount_cents: refund.amount_cents,
      currency: session.currency,
    });
    return res.status(201).json(refund);
  };

  return createService({
    serviceName: 'payments-sim',
    ping: async () => true,
    routes: (app) => {
      app.post('/v1/checkout-sessions', (req, res) => {
        const session = parseSession((req.body ?? {}) as Record<string, unknown>, options.publicUrl);
        sessions.set(session.id, session);
        res.status(201).json(session);
      });
      app.get('/v1/checkout-sessions/:id', (req, res) => {
        res.json(find(req));
      });
      app.post('/v1/refunds', createRefund);
      app.get('/v1/webhook-samples', (_req, res) => {
        res.json(buildSamples(options.webhookSecret));
      });

      app.get('/s/:id', (req, res) => {
        const session = find(req);
        res.type('html').send(session.status === 'open' ? checkoutPage(session) : resultPage(session, session.status));
      });
      app.post('/s/:id/3ds', (req, res) => {
        res.type('html').send(challengePage(find(req)));
      });
      app.post('/s/:id/pay', (req, res) => settle(req, res, 'paid'));
      app.post('/s/:id/fail', (req, res) => settle(req, res, 'failed'));
    },
  });
}
