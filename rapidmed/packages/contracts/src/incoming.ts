import { z } from 'zod';
import { BedType, IsoDateTime, ShortId, Uuid } from './common.js';
import { TriageLevel, VitalSigns } from './entries.js';
import { ReservationStatus } from './reservations.js';

/**
 * GET /api/v1/hospitals/{id}/incoming (coordinator of that hospital, or supervisor).
 * US-07: early notice of each incoming patient with vital signs and arrival time.
 * The answer carries patient data, so the engine sends it with Cache-Control: no-store.
 */

export const VitalsReading = z.object({
  entry_id: Uuid,
  recorded_at: IsoDateTime,
  values: VitalSigns,
});
export type VitalsReading = z.infer<typeof VitalsReading>;

export const IncomingPatient = z.object({
  incident_id: Uuid,
  ambulance_id: ShortId.nullable(),
  reservation_id: z.string(),
  reservation_status: ReservationStatus,
  bed_type: BedType,
  /** Expected arrival time. */
  eta: IsoDateTime,
  /** True when the arrival time is an estimate (routing service down). */
  eta_estimated: z.boolean(),
  triage_level: TriageLevel.nullable(),
  opened_at: IsoDateTime.nullable(),
  handed_over_at: IsoDateTime.nullable(),
  /** Newest first, at most 5. Empty until the ambulance's first entries arrive. */
  vitals: z.array(VitalsReading).max(5),
});
export type IncomingPatient = z.infer<typeof IncomingPatient>;

export const IncomingResponse = z.object({
  hospital_id: ShortId,
  generated_at: IsoDateTime,
  /** Soonest arrival first. */
  patients: z.array(IncomingPatient),
});
export type IncomingResponse = z.infer<typeof IncomingResponse>;
