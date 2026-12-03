import { z } from 'zod';
import { ShortId, Uuid } from './common.js';
import { CommandStatus } from './commands.js';
import { ReservationStatus } from './reservations.js';

/**
 * Live events (SAD Table 11, ADR-007).
 *
 * A module writes an event into the Notification outbox in the same database
 * transaction as its own change. Notification then pushes it to the web portal
 * over Server-Sent Events at GET /events.
 *
 * Zero-PHI rule (C8): an event carries its type and IDs only, never names,
 * vital signs or summaries. The portal uses it as a signal to fetch fresh data.
 */

export const EVENT_DATA = {
  /** Reservation: a bed was held, released, expired or moved. */
  'reservation.changed': z.strictObject({
    reservation_id: z.string(),
    hospital_id: ShortId,
    incident_id: Uuid,
    status: ReservationStatus,
  }),
  /** Vitals ingest: new entries arrived for a case. */
  'incident.changed': z.strictObject({
    incident_id: Uuid,
  }),
  /** Reservation: a coordinator changed the beds of a hospital. */
  'capacity.changed': z.strictObject({
    hospital_id: ShortId,
  }),
  /** Notification: an override command changed state. */
  'command.changed': z.strictObject({
    command_id: z.string(),
    ambulance_id: ShortId,
    status: CommandStatus,
  }),
  /** Fleet tracking: an ambulance's status or connection changed. */
  'ambulance.changed': z.strictObject({
    ambulance_id: ShortId,
  }),
} as const;

export type EventType = keyof typeof EVENT_DATA;
export const EVENT_TYPES = Object.keys(EVENT_DATA) as EventType[];
export type EventData<T extends EventType> = z.infer<(typeof EVENT_DATA)[T]>;

/** What a module hands to Notification to send. subject_id is the main ID of the change. */
export type OutboxEventInput = {
  [T in EventType]: { type: T; subject_id: string; data: EventData<T> };
}[EventType];

/** One event as the portal receives it (the SSE `event:` line is `type`, the `data:` line is `data`). */
export type LiveEvent = OutboxEventInput & { event_id: string };

/** Checks an event against its type's shape. Throws if it carries anything else. */
export function parseEvent(input: { type: string; subject_id: string; data: unknown }): OutboxEventInput {
  if (!(input.type in EVENT_DATA)) {
    throw new Error(`Unknown event type: ${input.type}`);
  }
  const type = input.type as EventType;
  const data = EVENT_DATA[type].parse(input.data);
  return { type, subject_id: input.subject_id, data } as OutboxEventInput;
}
