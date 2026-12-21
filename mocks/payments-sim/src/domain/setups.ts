import { randomUUID } from 'node:crypto';
import { DomainError } from './payments.js';

export const CARDS = { visa: '4242', mastercard: '4444' } as const;
export type Brand = keyof typeof CARDS;

export type Setup = {
  id: string;
  url: string;
  status: 'open' | 'saved' | 'failed';
  return_url?: string;
};

export type SavedCard = { id: string; brand: Brand; last4: string };

/** Creates an open setup session whose hosted page is `<publicUrl>/setup/<id>`. */
export function createSetup(returnUrl: string | undefined, publicUrl: string): Setup {
  const id = `seti_${randomUUID()}`;
  const setup: Setup = { id, url: `${publicUrl}/setup/${id}`, status: 'open' };
  if (returnUrl) setup.return_url = returnUrl;
  return setup;
}

/** Gives an open setup its result. A setup takes one result only; a saved one answers the new card. */
export function finishSetup(setup: Setup, result: 'saved' | 'failed', brand: Brand): SavedCard | null {
  if (setup.status !== 'open') throw new DomainError('conflict', `Setup already ${setup.status}`);
  setup.status = result;
  if (result === 'failed') return null;
  return { id: `pm_${randomUUID()}`, brand, last4: CARDS[brand] };
}
