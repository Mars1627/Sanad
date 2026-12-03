import { z } from 'zod';
import { IsoDateTime } from './common.js';

/** GET /api/v1/health (public). Polled every 30 s (SAD Section 3.4). 200 when up, 503 when the database is down. */
export const HealthResponse = z.object({
  status: z.enum(['ok', 'degraded']),
  database: z.enum(['up', 'down']),
  time: IsoDateTime,
  version: z.string(),
});
export type HealthResponse = z.infer<typeof HealthResponse>;
