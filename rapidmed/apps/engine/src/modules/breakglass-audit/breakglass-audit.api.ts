import { Inject, Injectable, Logger } from '@nestjs/common';
import { PATIENT_SUMMARY_PORT, type PatientSummaryPort } from '../../adapters/sanad-client/index.js';
import type { Queryable } from '../../platform/db/database.js';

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

/**
 * What other modules may ask of Break-glass and audit (exported from index.ts). Owner: Marwan.
 */
@Injectable()
export class BreakglassAuditApi {
  private readonly logger = new Logger('BreakglassAudit');

  constructor(@Inject(PATIENT_SUMMARY_PORT) private readonly sanad: PatientSummaryPort) {}

  /**
   * Vitals ingest calls this for each `summary_read` outbox entry. Write the audit
   * record with `tx`, Vitals ingest's transaction, so the record is stored exactly
   * when the entry is acknowledged to the tablet, never twice and never lost.
   * STUB: logs it. Feature 2 writes an audit record.
   */
  async recordOfflineRead(_tx: Queryable, read: OfflineSummaryRead): Promise<void> {
    this.logger.log(`(stub) offline ${read.access} read of a summary for incident ${read.incident_id}`);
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
