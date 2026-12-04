import { Injectable } from '@nestjs/common';
import type { PatientSummary } from '@rapidmed/contracts';
import type { PatientSummaryPort, SummaryRequest } from './patient-summary.port.js';

/**
 * Sanad FHIR client (owner: Marwan).
 *
 * STUB: answers one made-up summary without calling anyone.
 * Feature 2 replaces it: read AllergyIntolerance, Condition and MedicationStatement
 * from fake Sanad at SANAD_BASE_URL (FHIR R4), behind a sliding-window limiter of
 * 60 requests in 60 s with 3 slots kept for break-glass, a 2 s timeout and an
 * encrypted episode cache (ADR-005, QAS-6).
 *
 * The sign-in is ready: inject SanadSignIn (sanad-sign-in.ts) and send
 * `Authorization: Bearer ${await this.signIn.bearer()}` with every FHIR request;
 * after a 401 from Sanad, call this.signIn.forget() and try once more.
 */
@Injectable()
export class SanadClientAdapter implements PatientSummaryPort {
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
}
