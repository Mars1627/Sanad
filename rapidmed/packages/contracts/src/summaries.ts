import { z } from 'zod';
import { IsoDateTime, ShortId, Uuid } from './common.js';

/**
 * Patient summaries from Sanad and the break-glass audit (US-04, US-13, ASR-3, ASR-5).
 * Owner: Marwan (Break-glass and audit, Sanad FHIR client).
 * The patient ID always travels in the body, never in a URL.
 */

export const PatientRef = z.string().trim().min(1).max(64);

/** POST /api/v1/summaries/consent (paramedic): the patient agreed. */
export const ConsentSummaryRequest = z.object({
  patient_ref: PatientRef,
  incident_id: Uuid,
});
export type ConsentSummaryRequest = z.infer<typeof ConsentSummaryRequest>;

/** POST /api/v1/summaries/break-glass (paramedic): the patient cannot consent, so a reason is required. */
export const BreakGlassRequest = ConsentSummaryRequest.extend({
  reason: z.string().trim().min(1).max(500),
});
export type BreakGlassRequest = z.infer<typeof BreakGlassRequest>;

export const PatientSummary = z.object({
  patient_ref: PatientRef,
  source: z.enum(['sanad', 'cache']),
  allergies: z.array(z.string()),
  conditions: z.array(z.string()),
  medications: z.array(z.string()),
  /** Parts Sanad could not return, for example ["medications"]. */
  missing: z.array(z.string()),
});
export type PatientSummary = z.infer<typeof PatientSummary>;

/** GET /api/v1/audit/records?from=&to=&flagged_only= (supervisor). */
export const AuditQuery = z.object({
  from: IsoDateTime,
  to: IsoDateTime,
  flagged_only: z.stringbool().optional(),
});
export type AuditQuery = z.infer<typeof AuditQuery>;

export const AuditRecord = z.object({
  seq: z.number().int(),
  at: IsoDateTime,
  user_id: z.string(),
  ambulance_id: ShortId.nullable(),
  incident_id: Uuid,
  patient_ref: PatientRef,
  access: z.enum(['consent', 'break_glass']),
  reason: z.string().nullable(),
  flagged_for_review: z.boolean(),
  hash: z.string(),
});
export type AuditRecord = z.infer<typeof AuditRecord>;

export const AuditRecordsResponse = z.object({ records: z.array(AuditRecord) });
export type AuditRecordsResponse = z.infer<typeof AuditRecordsResponse>;
