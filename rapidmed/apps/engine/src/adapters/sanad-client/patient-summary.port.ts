import type { PatientSummary } from '@rapidmed/contracts';
import type { Queryable } from '../../platform/db/database.js';

/**
 * PatientSummaryPort (SAD Table 12): how Break-glass and audit reads a patient's
 * allergies, conditions and medications without knowing FHIR.
 *
 * RapidMed keeps a summary only while Sanad's lease on it runs: renewed while the
 * case is open, wiped at handover or when Sanad refuses a renewal (ADR-005).
 */
export interface SummaryRequest {
  patient_ref: string;
  incident_id: string;
  /** The paramedic who asked (sent to Sanad as the acting user). */
  acting_user_id: string;
  access: 'consent' | 'break_glass';
  /** Required for break-glass. */
  reason?: string;
}

export interface PatientSummaryPort {
  fetchSummary(request: SummaryRequest): Promise<PatientSummary>;
  /**
   * The case was handed over: wipe every summary kept for it. Runs inside the
   * transaction that stores the handover (`tx`), so the wipe is kept exactly when
   * the handover is. Never waits for Sanad.
   */
  handOver(tx: Queryable, incidentId: string): Promise<void>;
}

/** Inject with @Inject(PATIENT_SUMMARY_PORT). */
export const PATIENT_SUMMARY_PORT = Symbol('PatientSummaryPort');
