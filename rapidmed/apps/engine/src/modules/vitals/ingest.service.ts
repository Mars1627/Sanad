import { Injectable, Logger } from '@nestjs/common';
import type { OutboxEntry, PostEntriesRequest, PostEntriesResponse } from '@rapidmed/contracts';
import { Database, type Queryable } from '../../platform/db/database.js';
import type { AuthUser } from '../access/index.js';
import { BreakglassAuditApi } from '../breakglass-audit/index.js';
import { NotificationApi } from '../notification/index.js';
import { planBatch } from './batch-plan.js';
import { type EntrySource, IngestRepository } from './ingest.repository.js';

/**
 * Vitals ingest (owner: Omar): stores the app's outbox entries exactly once and in
 * order (US-02, ASR-2, QAS-1, ADR-003).
 *
 * One batch is one transaction: the entries, the new ack_seq, the audit records of
 * summaries read offline, the wipe of a handed-over case's patient summary and the
 * live events are all kept, or none of them. So if anything fails, the tablet simply
 * sends the same batch again.
 */
@Injectable()
export class IngestService {
  private readonly logger = new Logger('VitalsIngest');

  constructor(
    private readonly db: Database,
    private readonly repository: IngestRepository,
    private readonly notifications: NotificationApi,
    private readonly audit: BreakglassAuditApi,
  ) {}

  async receive(user: AuthUser, request: PostEntriesRequest): Promise<PostEntriesResponse> {
    const source: EntrySource = { user_id: user.user_id, ambulance_id: user.ambulance_id, device_id: request.device_id };
    const firstSeq = request.entries[0]!.seq;

    return this.db.transaction(async (tx) => {
      const ackSeq = await this.repository.lockStream(tx, source.device_id, source.user_id, firstSeq - 1);
      const plan = planBatch(ackSeq, request.entries);
      if (plan.gap) {
        this.logger.warn(
          `Entries ${plan.gap.from} to ${plan.gap.to} from device ${source.device_id} (user ${source.user_id}) were never stored here; continuing after them`,
        );
      }

      const changedCases = new Set<string>();
      let stored = 0;
      for (const entry of plan.apply) {
        if (!(await this.store(tx, entry, source))) continue;
        stored++;
        if (entry.kind !== 'summary_read') changedCases.add(entry.incident_id);
      }
      if (plan.apply.length > 0) await this.repository.setAckSeq(tx, source.device_id, source.user_id, plan.ackSeq);

      // One event per changed case, IDs only (C8). A coordinator's portal reloads its
      // incoming list if the case is on it (US-07).
      for (const incidentId of changedCases) {
        await this.notifications.enqueue(tx, { type: 'incident.changed', subject_id: incidentId, data: { incident_id: incidentId } });
      }
      return { ack_seq: plan.ackSeq, applied: stored, skipped: plan.skipped + (plan.apply.length - stored) };
    });
  }

  /**
   * Stores one entry. Answers false for an entry about another ambulance's case: it is
   * acknowledged (so this tablet's stream never stops) but not stored, and logged.
   */
  private async store(tx: Queryable, entry: OutboxEntry, source: EntrySource): Promise<boolean> {
    if (entry.kind === 'summary_read') {
      // A summary the crew opened while offline: its audit record is written now (R-5).
      // Audited whatever case it names: a read is recorded even if nothing else is.
      await this.audit.recordOfflineRead(tx, {
        incident_id: entry.incident_id,
        patient_ref: entry.payload.patient_ref,
        access: entry.payload.access,
        ...(entry.payload.reason === undefined ? {} : { reason: entry.payload.reason }),
        read_at: entry.recorded_at,
        user_id: source.user_id,
        ambulance_id: source.ambulance_id,
      });
      return true;
    }
    if (!(await this.repository.claimIncident(tx, entry.incident_id, source))) {
      this.logger.warn(`Entry ${entry.seq} from user ${source.user_id} is about another ambulance's case ${entry.incident_id}; not stored`);
      return false;
    }
    switch (entry.kind) {
      case 'incident_opened':
        await this.repository.setOpened(tx, entry.incident_id, entry.recorded_at);
        break;
      case 'patient_identified':
        await this.repository.setPatient(tx, entry.incident_id, entry.payload.patient_ref);
        break;
      case 'vitals':
        await this.repository.insertVitals(tx, entry, source);
        break;
      case 'triage':
        await this.repository.setTriage(tx, entry.incident_id, entry.payload.level, entry.recorded_at);
        break;
      case 'handover':
        await this.repository.setHandover(tx, entry.incident_id, entry.recorded_at, entry.payload.hospital_id ?? null);
        // The patient summary is kept only while the case is open: wipe it now (ADR-005).
        await this.audit.caseHandedOver(tx, entry.incident_id);
        break;
    }
    return true;
  }
}
