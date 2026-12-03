import type { PatientSummary } from '@rapidmed/contracts';

/**
 * PatientSummaryPort (SAD Table 12): how Break-glass and audit reads a patient's
 * allergies, conditions and medications without knowing FHIR.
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
}

/** Inject with @Inject(PATIENT_SUMMARY_PORT). */
export const PATIENT_SUMMARY_PORT = Symbol('PatientSummaryPort');
