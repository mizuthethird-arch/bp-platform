import { randomUUID } from 'node:crypto';
import { AppError, createService, type ErrorCode } from '@barpraza/service-kit';
import express, { type Request, type RequestHandler, type Response } from 'express';
import type { z } from 'zod';
import { DomainError } from '../../domain/errors.js';
import { verifyVapid } from '../../domain/vapid.js';
import { createSubscription, decrypt, type TestSubscription } from '../../domain/webpush.js';
import { capturedQuerySchema, pushHeadersSchema } from './schemas.js';

export type PushSinkOptions = { vapidPublicKey: string; publicUrl: string };

type Captured = {
  id: string;
  subscription_id: string;
  received_at: string;
  payload: string;
  ttl?: number | undefined;
  topic?: string | undefined;
  urgency?: string | undefined;
  vapid_subject: string;
};

const CODE_BY_KIND: Record<DomainError['kind'], ErrorCode> = {
  not_found: 'not_found',
  unauthorized: 'invalid_credentials',
  invalid: 'bad_request',
};

/** Wraps a route so a DomainError answers with the matching error code. */
const guard =
  (route: (req: Request, res: Response) => void): RequestHandler =>
  (req, res) => {
    try {
      route(req, res);
    } catch (error) {
      if (error instanceof DomainError) throw new AppError(CODE_BY_KIND[error.kind], error.message);
      throw error;
    }
  };

/** Hides Content-Encoding from the body parser, which would try to decompress it, and keeps it for the route. */
const keepEncodedBody: RequestHandler = (req, res, next) => {
  res.locals.encoding = req.header('content-encoding');
  delete req.headers['content-encoding'];
  next();
};

/** Parses with a zod schema, or fails with validation_error naming the fields. */
function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new AppError('validation_error', parsed.error.issues.map((issue) => issue.path.join('.')).join(', '));
  }
  return parsed.data;
}

/**
 * Builds the push sink: a Web Push endpoint that checks the VAPID token, decrypts the aes128gcm payload with the key
 * pair of a test subscription and keeps every request in memory for tests to read with GET /captured.
 */
export function buildApp(options: PushSinkOptions) {
  const subscriptions = new Map<string, TestSubscription>();
  let captured: Captured[] = [];

  return createService({
    serviceName: 'push-sink',
    ping: async () => true,
    routes: (app) => {
      app.post('/subscriptions', (_req, res) => {
        const subscription = createSubscription();
        const id = randomUUID();
        subscriptions.set(id, subscription);
        res.status(201).json({
          id,
          endpoint: `${options.publicUrl}/push/${id}`,
          keys: { p256dh: subscription.publicKey, auth: subscription.auth },
        });
      });

      app.post(
        '/push/:id',
        keepEncodedBody,
        express.raw({ type: () => true, limit: '10kb' }),
        guard((req, res) => {
          const id = String(req.params.id);
          const subscription = subscriptions.get(id);
          if (!subscription) throw new DomainError('not_found', 'Subscription not found');
          const { subject } = verifyVapid(req.header('authorization'), options.vapidPublicKey, Math.floor(Date.now() / 1000));
          if (res.locals.encoding !== 'aes128gcm') throw new DomainError('invalid', 'Content-Encoding must be aes128gcm');
          let payload: string;
          try {
            payload = decrypt(req.body as Buffer, subscription);
          } catch {
            throw new DomainError('invalid', 'The payload could not be decrypted');
          }
          const headers = parse(pushHeadersSchema, {
            ttl: req.header('ttl'),
            topic: req.header('topic'),
            urgency: req.header('urgency'),
          });
          captured.push({
            id: randomUUID(),
            subscription_id: id,
            received_at: new Date().toISOString(),
            payload,
            ...headers,
            vapid_subject: subject,
          });
          res.status(201).end();
        }),
      );

      app.get('/captured', (req, res) => {
        const { subscription_id } = parse(capturedQuerySchema, req.query);
        res.json(subscription_id ? captured.filter((entry) => entry.subscription_id === subscription_id) : captured);
      });
      app.delete('/captured', (_req, res) => {
        captured = [];
        res.status(204).end();
      });

      app.get('/vapid-public-key', (_req, res) => {
        res.json({ public_key: options.vapidPublicKey });
      });
    },
  });
}
