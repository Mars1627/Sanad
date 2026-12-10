import { Inject, Injectable } from '@nestjs/common';
import { PATIENT_SUMMARY_PORT, type PatientSummaryPort } from '../../adapters/sanad-client/index.js';
import type { Queryable } from '../../platform/db/database.js';
import { AuditRepository } from './audit.repository.js';

/** A summary the crew opened while offline, reported later through the outbox (R-5). */
export interface OfflineSummaryRead {
  incident_id: string;
  patient_ref: string;
  access: 'consent' | 'break_glass';
  reason?: string;
  read_at: string;
  user_id: string;
  ambulance_id: string | null;
}

const MISSING_OFFLINE_REASON = 'No reason sent by the tablet';

/**
 * What other modules may ask of Break-glass and audit (exported from index.ts). Owner: Marwan.
 */
@Injectable()
export class BreakglassAuditApi {
  constructor(
    private readonly audit: AuditRepository,
    @Inject(PATIENT_SUMMARY_PORT) private readonly sanad: PatientSummaryPort,
  ) {}

  /**
   * Vitals ingest calls this for each `summary_read` outbox entry. Writes the audit
   * record inside `tx` (Vitals ingest's transaction) so it commits atomically with
   * the outbox acknowledgement—never twice and never lost.
   */
  async recordOfflineRead(tx: Queryable, read: OfflineSummaryRead): Promise<void> {
    const trimmed = read.reason?.trim() ?? '';
    const reason =
      read.access === 'break_glass' ? (trimmed.length > 0 ? trimmed : MISSING_OFFLINE_REASON) : null;

    await this.audit.append(tx, {
      at: read.read_at,
      user_id: read.user_id,
      ambulance_id: read.ambulance_id,
      incident_id: read.incident_id,
      patient_ref: read.patient_ref,
      access: read.access,
      reason,
      offline: true,
      flagged_for_review: read.access === 'break_glass',
    });
  }

  /**
   * Vitals ingest calls this once for each handover it stores, with its transaction
   * (`tx`). A patient summary is kept only while the case is open, so the handover
   * wipes it, together with the handover itself (ADR-005, R-5).
   */
  async caseHandedOver(tx: Queryable, incidentId: string): Promise<void> {
    await this.sanad.handOver(tx, incidentId);
  }
}
