import { z } from 'zod';

export const capturedQuerySchema = z.object({ subscription_id: z.string().optional() });

export const pushHeadersSchema = z.object({
  ttl: z.coerce.number().int().min(0).optional(),
  topic: z.string().optional(),
  urgency: z.enum(['very-low', 'low', 'normal', 'high']).optional(),
});
