import { Injectable, Logger } from '@nestjs/common';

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

  /**
   * Vitals ingest calls this for each `summary_read` outbox entry, inside its own
   * transaction. STUB: logs it. Feature 2 writes an audit record.
   */
  async recordOfflineRead(read: OfflineSummaryRead): Promise<void> {
    this.logger.log(`(stub) offline ${read.access} read of a summary for incident ${read.incident_id}`);
  }
}
