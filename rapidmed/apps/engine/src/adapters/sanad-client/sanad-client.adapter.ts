import { Injectable, Logger } from '@nestjs/common';
import type { PatientSummary } from '@rapidmed/contracts';
import type { Queryable } from '../../platform/db/database.js';
import type { PatientSummaryPort, SummaryRequest } from './patient-summary.port.js';

/**
 * Sanad FHIR client (owner: Marwan).
 *
 * STUB: answers one made-up summary without calling anyone, and keeps nothing.
 * Feature 2 replaces it: read AllergyIntolerance, Condition and MedicationStatement
 * from fake Sanad at SANAD_BASE_URL (FHIR R4), behind a sliding-window limiter of
 * 60 requests in 60 s with 3 slots kept for break-glass, a 2 s timeout and an
 * encrypted episode cache (ADR-005, QAS-6).
 *
 * The cache keeps a summary only while Sanad's lease on it runs: renew the lease
 * every 2 minutes while the case is open, and delete the copy at handover
 * (handOver below) or as soon as Sanad refuses a renewal or the lease runs out.
 *
 * The sign-in is ready: inject SanadSignIn (sanad-sign-in.ts) and send
 * `Authorization: Bearer ${await this.signIn.bearer()}` with every FHIR request;
 * after a 401 from Sanad, call this.signIn.forget() and try once more.
 */
@Injectable()
export class SanadClientAdapter implements PatientSummaryPort {
  private readonly logger = new Logger('SanadClient');

  async fetchSummary(request: SummaryRequest): Promise<PatientSummary> {
    return {
      patient_ref: request.patient_ref,
      source: 'sanad',
      allergies: ['Penicillin'],
      conditions: ['Asthma'],
      medications: ['Salbutamol'],
      missing: [],
    };
  }

  /**
   * Break-glass and audit calls this when a case is handed over, with Vitals
   * ingest's transaction (`tx`).
   * STUB: nothing is kept yet, so nothing to wipe. Feature 2: delete the case's
   * cached summaries with `tx`, then tell Sanad the lease can end ($hand-over)
   * without waiting for the answer. If that call fails, only log it: nothing
   * renews the lease any more, so it ends within 5 minutes anyway.
   */
  async handOver(_tx: Queryable, incidentId: string): Promise<void> {
    this.logger.log(`(stub) case ${incidentId} handed over; no summary kept, nothing to wipe`);
  }
}
