import { z } from 'zod';
import { IsoDateTime, ShortId } from './common.js';

/**
 * Destination overrides and the paramedic app's command inbox (US-11, ASR-6, QAS-9).
 * US-11 waits until after Milestone 3, so these endpoints are stubs for now.
 */

export const CommandStatus = z.enum(['sent', 'delivered', 'acknowledged', 'not_delivered']);
export type CommandStatus = z.infer<typeof CommandStatus>;

/** POST /api/v1/ambulances/{id}/commands (supervisor). Needs an Idempotency-Key header. */
export const OverrideCommandRequest = z.object({
  target_hospital_id: ShortId,
  reason: z.string().trim().max(500).optional(),
});
export type OverrideCommandRequest = z.infer<typeof OverrideCommandRequest>;

export const Command = z.object({
  command_id: z.string(),
  ambulance_id: ShortId,
  type: z.literal('override_destination'),
  target_hospital_id: ShortId,
  status: CommandStatus,
  sent_at: IsoDateTime,
  delivered_at: IsoDateTime.nullable(),
  acked_at: IsoDateTime.nullable(),
});
export type Command = z.infer<typeof Command>;

/** GET /api/v1/commands (supervisor) and GET /api/v1/inbox (paramedic). */
export const CommandListResponse = z.object({ commands: z.array(Command) });
export type CommandListResponse = z.infer<typeof CommandListResponse>;
