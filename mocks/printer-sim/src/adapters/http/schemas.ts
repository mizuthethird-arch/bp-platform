import { z } from 'zod';

export const jobsQuerySchema = z.object({ printer: z.string().optional() });
