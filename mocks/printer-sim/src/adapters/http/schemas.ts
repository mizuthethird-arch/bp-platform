import { z } from 'zod';
import { PRINTER_STATES } from '../../domain/printers.js';

export const jobsQuerySchema = z.object({ printer: z.string().optional() });

export const stateSchema = z.object({ state: z.enum(PRINTER_STATES) });
