import { z } from 'zod';
import { METHODS } from '../../domain/payments.js';
import { CARDS, type Brand } from '../../domain/setups.js';

const MAX_AMOUNT_CENTS = 10_000_000;

const webUrl = z.url().refine((value) => /^https?:\/\//.test(value), 'must be an http or https URL');

export const createSessionSchema = z.object({
  amount_cents: z.number().int().min(1).max(MAX_AMOUNT_CENTS),
  currency: z.literal('EUR'),
  method: z.enum(METHODS).optional(),
  return_url: webUrl.optional(),
});

export const refundSchema = z.object({
  session_id: z.string(),
  amount_cents: z.number().int().min(1).optional(),
});

export const choiceSchema = z.object({ method: z.enum(METHODS).optional() });

export const createSetupSchema = z.object({ return_url: webUrl.optional() });

export const cardChoiceSchema = z.object({
  card: z.enum(Object.keys(CARDS) as [Brand, ...Brand[]]).optional(),
});
