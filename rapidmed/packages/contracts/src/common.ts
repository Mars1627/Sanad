import { z } from 'zod';

/**
 * Shapes used by every part of RapidMed (SAD Section 4.1).
 * Timestamps are ISO-8601 in UTC, IDs made offline are UUIDs made on the client.
 */

/** All REST endpoints live under this prefix. The live event stream is at /events. */
export const API_PREFIX = '/api/v1';
export const EVENTS_PATH = '/events';

/** The three roles of US-01. */
export const Role = z.enum(['paramedic', 'coordinator', 'supervisor']);
export type Role = z.infer<typeof Role>;

/** A UUID made on the client (incidents, outbox entries, idempotency keys, devices). */
export const Uuid = z.uuid();
export type Uuid = z.infer<typeof Uuid>;

/** An ISO-8601 timestamp, for example 2026-12-08T10:15:00.000Z. */
export const IsoDateTime = z.iso.datetime({ offset: true });
export type IsoDateTime = z.infer<typeof IsoDateTime>;

/** A short readable ID such as h-01 (hospital), amb-01 (ambulance) or r-91c2 (reservation). */
export const ShortId = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'Use 1 to 40 letters, digits, "-" or "_"');
export type ShortId = z.infer<typeof ShortId>;

export const HospitalId = ShortId;
export const AmbulanceId = ShortId;

/** Bed types a hospital reports and a crew can ask for. Ziad owns this list (Reservation). */
export const BedType = z.enum(['resuscitation', 'icu', 'general']);
export type BedType = z.infer<typeof BedType>;

export const LatLon = z.object({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
});
export type LatLon = z.infer<typeof LatLon>;

/** Machine-readable error codes (SAD Table 13). */
export const ErrorCode = z.enum([
  'VALIDATION_FAILED',
  'REASON_MISSING',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'NO_BED',
  'NO_BED_AT_TARGET',
  'AUDIT_UNAVAILABLE',
  'SANAD_UNAVAILABLE',
  'INTERNAL',
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

/**
 * One error format for every endpoint: RFC 9457 problem details plus our
 * `code` and `request_id` (SAD Section 4.5). Extra fields are allowed,
 * for example `next_best_hospital` on 409 NO_BED or `errors` on 400.
 */
export const ProblemDetails = z.looseObject({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  detail: z.string().optional(),
  code: ErrorCode,
  request_id: z.string(),
});
export type ProblemDetails = z.infer<typeof ProblemDetails>;

/** One field that failed validation, listed in a 400 VALIDATION_FAILED answer. */
export const FieldError = z.object({ path: z.string(), message: z.string() });
export type FieldError = z.infer<typeof FieldError>;
