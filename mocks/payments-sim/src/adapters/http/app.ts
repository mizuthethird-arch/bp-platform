import { AppError, createService, type ErrorCode } from '@barpraza/service-kit';
import express, { type Express, type Request, type RequestHandler, type Response } from 'express';
import type { z } from 'zod';
import { createSession, DomainError, refund, settle, type Method, type Refund, type Session } from '../../domain/payments.js';
import { buildEvent, buildSamples } from '../../domain/signing.js';
import { deliver } from '../providers/webhook.js';
import { createSetup, finishSetup, type SavedCard, type Setup } from '../../domain/setups.js';
import { challengePage, checkoutPage, resultPage, setupPage, setupResultPage } from './pages.js';
import { cardChoiceSchema, choiceSchema, createSessionSchema, createSetupSchema, refundSchema } from './schemas.js';

export type PaymentsSimOptions = { publicUrl: string; webhookSecret: string; webhookUrl?: string | undefined };

const CODE_BY_KIND: Record<DomainError['kind'], ErrorCode> = {
  not_found: 'not_found',
  conflict: 'bad_request',
  invalid: 'validation_error',
};

/** Wraps a route so a DomainError answers with the matching error code. */
const guard =
  (route: (req: Request, res: Response) => Promise<void> | void): RequestHandler =>
  async (req, res) => {
    try {
      await route(req, res);
    } catch (error) {
      if (error instanceof DomainError) throw new AppError(CODE_BY_KIND[error.kind], error.message);
      throw error;
    }
  };

/** Parses a request body with a zod schema, or fails with validation_error naming the fields. */
function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new AppError('validation_error', parsed.error.issues.map((issue) => issue.path.join('.')).join(', '));
  }
  return parsed.data;
}

/** The method chosen on the page, else the one the session was opened with, else card. */
const chosenMethod = (req: Request, session: Session): Method =>
  parseBody(choiceSchema, req.body ?? {}).method ?? session.method ?? 'card';

/**
 * Builds the payments simulator: sessions in memory, a hosted payment page and signed webhooks
 * sent to the configured url.
 */
export function buildApp(options: PaymentsSimOptions): Express {
  const sessions = new Map<string, Session>();
  const refundsByKey = new Map<string, Refund>();
  const setups = new Map<string, Setup>();
  const cards = new Map<string, SavedCard>();

  const find = (id: string): Session => {
    const session = sessions.get(id);
    if (!session) throw new DomainError('not_found', 'Session not found');
    return session;
  };

  const notify = async (type: string, data: Record<string, unknown>) => {
    if (options.webhookUrl) await deliver(options.webhookUrl, options.webhookSecret, buildEvent(type, data));
  };

  const finish = (status: 'paid' | 'failed') =>
    guard(async (req, res) => {
      const session = find(String(req.params.id));
      const method = chosenMethod(req, session);
      settle(session, status);
      session.method = method;
      const { id, amount_cents, currency } = session;
      const data = { session_id: id, amount_cents, currency, method };
      if (status === 'paid') await notify('payment.succeeded', data);
      else await notify('payment.failed', { ...data, reason: 'card_declined' });
      res.type('html').send(resultPage(session, status));
    });

  const findSetup = (id: string): Setup => {
    const setup = setups.get(id);
    if (!setup) throw new DomainError('not_found', 'Setup not found');
    return setup;
  };

  const finishSetupRoute = (result: 'saved' | 'failed') =>
    guard(async (req, res) => {
      const setup = findSetup(String(req.params.id));
      const brand = parseBody(cardChoiceSchema, req.body ?? {}).card ?? 'visa';
      const card = finishSetup(setup, result, brand);
      if (card) {
        cards.set(card.id, card);
        await notify('setup.succeeded', { setup_id: setup.id, payment_method: card });
      }
      res.type('html').send(setupResultPage(setup));
    });

  const createRefund = guard(async (req, res) => {
    const key = req.header('idempotency-key');
    const first = key ? refundsByKey.get(key) : undefined;
    if (first) {
      res.status(201).json(first);
      return;
    }
    const body = parseBody(refundSchema, req.body);
    const session = find(body.session_id);
    const done = refund(session, body.amount_cents);
    if (key) refundsByKey.set(key, done);
    await notify('refund.succeeded', {
      refund_id: done.id,
      session_id: session.id,
      amount_cents: done.amount_cents,
      currency: session.currency,
    });
    res.status(201).json(done);
  });

  return createService({
    serviceName: 'payments-sim',
    ping: async () => true,
    routes: (app) => {
      app.use('/s', express.urlencoded({ extended: false, limit: '1kb' }));
      app.use('/setup', express.urlencoded({ extended: false, limit: '1kb' }));
      app.post('/v1/setup-sessions', (req, res) => {
        const setup = createSetup(parseBody(createSetupSchema, req.body ?? {}).return_url, options.publicUrl);
        setups.set(setup.id, setup);
        res.status(201).json(setup);
      });
      app.delete(
        '/v1/payment-methods/:id',
        guard((req, res) => {
          const id = String(req.params.id);
          if (!cards.delete(id)) throw new DomainError('not_found', 'Payment method not found');
          res.json({ id, detached: true });
        }),
      );
      app.get(
        '/setup/:id',
        guard((req, res) => {
          const setup = findSetup(String(req.params.id));
          res.type('html').send(setup.status === 'open' ? setupPage(setup) : setupResultPage(setup));
        }),
      );
      app.post('/setup/:id/save', finishSetupRoute('saved'));
      app.post('/setup/:id/fail', finishSetupRoute('failed'));
      app.post('/v1/checkout-sessions', (req, res) => {
        const session = createSession(parseBody(createSessionSchema, req.body), options.publicUrl);
        sessions.set(session.id, session);
        res.status(201).json(session);
      });
      app.get(
        '/v1/checkout-sessions/:id',
        guard((req, res) => {
          res.json(find(String(req.params.id)));
        }),
      );

      app.post('/v1/refunds', createRefund);
      app.get('/v1/webhook-samples', (_req, res) => {
        res.json(buildSamples(options.webhookSecret));
      });

      app.get(
        '/s/:id',
        guard((req, res) => {
          const session = find(String(req.params.id));
          res.type('html').send(session.status === 'open' ? checkoutPage(session) : resultPage(session, session.status));
        }),
      );
      app.post(
        '/s/:id/3ds',
        guard((req, res) => {
          const session = find(String(req.params.id));
          const method = chosenMethod(req, session);
          res.type('html').send(challengePage(session, method));
        }),
      );
      app.post('/s/:id/pay', finish('paid'));
      app.post('/s/:id/fail', finish('failed'));
    },
  });
}
