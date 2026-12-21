import { randomUUID } from 'node:crypto';

export const METHODS = ['card', 'bizum', 'wallet'] as const;
export type Method = (typeof METHODS)[number];

export type Session = {
  id: string;
  url: string;
  status: 'open' | 'paid' | 'failed';
  amount_cents: number;
  currency: 'EUR';
  method: Method | null;
  return_url?: string;
  refunded_cents: number;
};

/** A rule the caller broke. The HTTP adapter turns the kind into a status. */
export class DomainError extends Error {
  readonly kind: 'not_found' | 'conflict' | 'invalid';

  constructor(kind: DomainError['kind'], message: string) {
    super(message);
    this.kind = kind;
  }
}

type NewSession = { amount_cents: number; method?: Method | undefined; return_url?: string | undefined };

/** Creates an open session whose hosted page is `<publicUrl>/s/<id>`. */
export function createSession(input: NewSession, publicUrl: string): Session {
  const id = `cs_${randomUUID()}`;
  const session: Session = {
    id,
    url: `${publicUrl}/s/${id}`,
    status: 'open',
    amount_cents: input.amount_cents,
    currency: 'EUR',
    method: input.method ?? null,
    refunded_cents: 0,
  };
  if (input.return_url) session.return_url = input.return_url;
  return session;
}

/** Gives an open session its result. A session takes one result only. */
export function settle(session: Session, status: 'paid' | 'failed'): void {
  if (session.status !== 'open') throw new DomainError('conflict', `Session already ${session.status}`);
  session.status = status;
}

export type Refund = { id: string; session_id: string; amount_cents: number; status: 'succeeded' };

/** Refunds the requested amount, or what is left when none is given. Only a paid session can be refunded. */
export function refund(session: Session, requested?: number): Refund {
  if (session.status !== 'paid') throw new DomainError('conflict', 'Only a paid session can be refunded');
  const remaining = session.amount_cents - session.refunded_cents;
  const amount = requested ?? remaining;
  if (amount < 1 || amount > remaining) {
    throw new DomainError('invalid', `amount_cents must be a whole number between 1 and ${remaining}`);
  }
  session.refunded_cents += amount;
  return { id: `re_${randomUUID()}`, session_id: session.id, amount_cents: amount, status: 'succeeded' };
}
