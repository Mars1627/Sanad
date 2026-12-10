import { z } from 'zod';
import { BedType, IsoDateTime, LatLon, ProblemDetails, ShortId, Uuid } from './common.js';

/**
 * Hospitals, beds and reservations (US-03, US-05, US-06, ASR-1, ASR-4).
 * Owner: Omar (Ranking, Reservation, Routing adapter; Feature 1).
 */

/** POST /api/v1/destinations (paramedic): the top 3 hospitals for this patient. */
export const DestinationsRequest = z.object({
  incident_id: Uuid,
  location: LatLon,
  bed_type: BedType,
});
export type DestinationsRequest = z.infer<typeof DestinationsRequest>;

export const RankedHospital = z.object({
  hospital_id: ShortId,
  name: z.string(),
  free_beds: z.number().int().min(0),
  travel_time_s: z.number().int().min(0),
  /** True when the travel time is a cached or straight-line estimate (QAS-2). */
  estimated: z.boolean(),
  /** When the coordinator last updated the beds, so the crew sees its age (US-06). */
  capacity_updated_at: IsoDateTime.nullable(),
  /** Where the hospital is, so the app can open driving directions in Google Maps. */
  location: LatLon.optional(),
});
export type RankedHospital = z.infer<typeof RankedHospital>;

export const DestinationsResponse = z.object({
  estimated: z.boolean(),
  hospitals: z.array(RankedHospital).max(3),
});
export type DestinationsResponse = z.infer<typeof DestinationsResponse>;

export const ReservationStatus = z.enum(['held', 'released', 'expired', 'moved']);
export type ReservationStatus = z.infer<typeof ReservationStatus>;

/** POST /api/v1/reservations (paramedic, online only). Needs an Idempotency-Key header. */
export const CreateReservationRequest = z.object({
  incident_id: Uuid,
  hospital_id: ShortId,
  bed_type: BedType,
  /**
   * Where the ambulance is now. Optional: it gives the hospital an arrival time and
   * the crew a next-best hospital on 409. Without it the engine uses the position of
   * this case's last POST /destinations.
   */
  location: LatLon.optional(),
});
export type CreateReservationRequest = z.infer<typeof CreateReservationRequest>;

export const Reservation = z.object({
  reservation_id: z.string(),
  incident_id: Uuid,
  hospital_id: ShortId,
  bed_type: BedType,
  status: ReservationStatus,
  expires_at: IsoDateTime,
});
export type Reservation = z.infer<typeof Reservation>;

/** 409 Conflict when the last bed was taken (Dynamic view 2, QAS-4). */
export const NoBedProblem = ProblemDetails.extend({
  code: z.literal('NO_BED'),
  next_best_hospital: RankedHospital.nullable(),
});
export type NoBedProblem = z.infer<typeof NoBedProblem>;

export const BedCapacity = z.object({
  bed_type: BedType,
  /** Set by the hospital's coordinator. */
  available: z.number().int().min(0),
  /** Active holds. Free beds = available - held. */
  held: z.number().int().min(0),
  updated_at: IsoDateTime.nullable(),
  updated_by: z.string().nullable(),
});
export type BedCapacity = z.infer<typeof BedCapacity>;

/** GET /api/v1/hospitals/{id}/capacity (coordinator). */
export const HospitalCapacity = z.object({
  hospital_id: ShortId,
  name: z.string(),
  beds: z.array(BedCapacity),
  /** True when available was lowered below held (R-9). */
  over_committed: z.boolean(),
});
export type HospitalCapacity = z.infer<typeof HospitalCapacity>;

/** PUT /api/v1/hospitals/{id}/capacity (coordinator). */
export const UpdateCapacityRequest = z.object({
  bed_type: BedType,
  available: z.number().int().min(0).max(10_000),
});
export type UpdateCapacityRequest = z.infer<typeof UpdateCapacityRequest>;

/** GET /api/v1/hospitals (supervisor): every hospital for the dispatch screen. */
export const HospitalSummary = z.object({
  hospital_id: ShortId,
  name: z.string(),
  location: LatLon,
  beds: z.array(BedCapacity),
});
export type HospitalSummary = z.infer<typeof HospitalSummary>;

export const HospitalListResponse = z.object({ hospitals: z.array(HospitalSummary) });
export type HospitalListResponse = z.infer<typeof HospitalListResponse>;
