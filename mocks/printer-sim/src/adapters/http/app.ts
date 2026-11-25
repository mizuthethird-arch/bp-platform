import { AppError, createService, type ErrorCode } from '@barpraza/service-kit';
import type { Request, RequestHandler, Response } from 'express';
import type { z } from 'zod';
import { DomainError } from '../../domain/errors.js';
import type { Job, Registry } from '../../domain/printers.js';
import { renderPng } from '../../domain/render.js';
import { jobsPage } from './pages.js';
import { jobsQuerySchema, stateSchema } from './schemas.js';

const CODE_BY_KIND: Record<DomainError['kind'], ErrorCode> = {
  not_found: 'not_found',
  invalid: 'validation_error',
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

/** Parses with a zod schema, or fails with validation_error naming the fields. */
function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new AppError('validation_error', parsed.error.issues.map((issue) => issue.path.join('.')).join(', '));
  }
  return parsed.data;
}

const toJson = ({ id, printer, received_at, text, cut, lines }: Job) => ({
  id,
  printer,
  received_at,
  text,
  cut,
  lines,
  png_url: `/jobs/${id}.png`,
});

/** Builds the HTTP side of printer-sim: the web view, the tickets as JSON and as PNG and the printer list. */
export function buildApp(registry: Registry) {
  return createService({
    serviceName: 'printer-sim',
    ping: async () => true,
    routes: (app) => {
      app.get('/', (_req, res) => {
        const printers = registry.printers().map((printer) => ({ ...printer, jobs: registry.jobs(printer.name) }));
        res.type('html').send(jobsPage(printers));
      });

      app.get('/printers', (_req, res) => {
        res.json(registry.printers());
      });

      app.post(
        '/printers/:name/state',
        guard((req, res) => {
          const name = String(req.params.name);
          const { state } = parse(stateSchema, req.body);
          registry.setState(name, state);
          res.json({ name, state });
        }),
      );

      app.get(
        '/jobs',
        guard((req, res) => {
          const { printer } = parse(jobsQuerySchema, req.query);
          res.json(registry.jobs(printer).map(toJson));
        }),
      );
      app.delete('/jobs', (_req, res) => {
        registry.clear();
        res.status(204).end();
      });

      app.get(
        '/jobs/:id.png',
        guard((req, res) => {
          const job = registry.job(String(req.params.id));
          if (!job) throw new DomainError('not_found', 'Ticket not found');
          res.type('png').send(renderPng(job));
        }),
      );
    },
  });
}
