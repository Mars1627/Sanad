import { Inject, Injectable } from '@nestjs/common';
import type { PatientSummary } from '@rapidmed/contracts';
import { PATIENT_SUMMARY_PORT, type PatientSummaryPort } from '../../adapters/sanad-client/index.js';
import type { AuthUser } from '../access/index.js';

/**
 * Break-glass and audit (owner: Marwan).
 *
 * STUB: asks the Sanad client for the summary and writes no audit record.
 * Feature 2 replaces it: check the reason, commit an append-only, hash-chained
 * audit record first, fail closed with 503 AUDIT_UNAVAILABLE if that write fails,
 * and only then read the summary (ADR-006, QAS-5).
 */
@Injectable()
export class BreakglassService {
  constructor(@Inject(PATIENT_SUMMARY_PORT) private readonly sanad: PatientSummaryPort) {}

  summary(
    request: { patient_ref: string; incident_id: string; reason?: string },
    user: AuthUser,
    access: 'consent' | 'break_glass',
  ): Promise<PatientSummary> {
    return this.sanad.fetchSummary({ ...request, acting_user_id: user.user_id, access });
  }
}
