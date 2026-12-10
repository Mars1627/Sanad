import { Injectable } from '@nestjs/common';
import type { AuditQuery, AuditRecord } from '@rapidmed/contracts';
import { Database, type Queryable } from '../../platform/db/database.js';
import { FIRST_PREV_HASH, hashRecord, type StoredAuditRecord } from './audit-hash.js';

/** Transaction-scoped advisory lock serializing hash-chain appends (727001 is migrations). */
const AUDIT_CHAIN_LOCK_ID = 727002;

export interface NewAuditRecord {
  at: string;
  user_id: string;
  ambulance_id: string | null;
  incident_id: string;
  patient_ref: string;
  access: 'consent' | 'break_glass';
  reason: string | null;
  offline: boolean;
  flagged_for_review: boolean;
}

interface AuditRow {
  seq: string | number;
  at: Date | string;
  user_id: string;
  ambulance_id: string | null;
  incident_id: string;
  patient_ref: string;
  access: 'consent' | 'break_glass';
  reason: string | null;
  offline: boolean;
  flagged_for_review: boolean;
  prev_hash: string;
  hash: string;
}

@Injectable()
export class AuditRepository {
  constructor(private readonly db: Database) {}

  /**
   * Appends one hash-chained row inside caller's transaction `tx`.
   * Serializes concurrent writers with `pg_advisory_xact_lock(727002)` so seq and prev_hash never race.
   */
  async append(tx: Queryable, input: NewAuditRecord): Promise<AuditRecord> {
    await tx.query('SELECT pg_advisory_xact_lock($1)', [AUDIT_CHAIN_LOCK_ID]);

    const prev = await tx.query<{ seq: string; hash: string }>(
      'SELECT seq, hash FROM audit.access_record ORDER BY seq DESC LIMIT 1',
    );
    const last = prev.rows[0];
    const seq = last ? Number(last.seq) + 1 : 1;
    const prevHash = last ? last.hash : FIRST_PREV_HASH;
    const atIso = new Date(input.at).toISOString();

    const hash = hashRecord(prevHash, {
      seq,
      at: atIso,
      user_id: input.user_id,
      ambulance_id: input.ambulance_id,
      incident_id: input.incident_id,
      patient_ref: input.patient_ref,
      access: input.access,
      reason: input.reason,
      offline: input.offline,
      flagged_for_review: input.flagged_for_review,
    });

    await tx.query(
      `INSERT INTO audit.access_record (
         seq, at, user_id, ambulance_id, incident_id, patient_ref,
         access, reason, offline, flagged_for_review, prev_hash, hash
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        seq,
        atIso,
        input.user_id,
        input.ambulance_id,
        input.incident_id,
        input.patient_ref,
        input.access,
        input.reason,
        input.offline,
        input.flagged_for_review,
        prevHash,
        hash,
      ],
    );

    return {
      seq,
      at: atIso,
      user_id: input.user_id,
      ambulance_id: input.ambulance_id,
      incident_id: input.incident_id,
      patient_ref: input.patient_ref,
      access: input.access,
      reason: input.reason,
      flagged_for_review: input.flagged_for_review,
      hash,
    };
  }

  /** Lists audit records in [from, to], newest first, for supervisor review (US-13, QAS-5). */
  async list(query: AuditQuery): Promise<AuditRecord[]> {
    const params: unknown[] = [query.from, query.to];
    let sql = `
      SELECT seq, at, user_id, ambulance_id, incident_id, patient_ref,
             access, reason, flagged_for_review, hash
      FROM audit.access_record
      WHERE at >= $1 AND at <= $2
    `;
    if (query.flagged_only) {
      sql += ' AND flagged_for_review = true';
    }
    sql += ' ORDER BY seq DESC';

    const result = await this.db.query<AuditRow>(sql, params);
    return result.rows.map((row) => ({
      seq: Number(row.seq),
      at: row.at instanceof Date ? row.at.toISOString() : new Date(row.at).toISOString(),
      user_id: row.user_id,
      ambulance_id: row.ambulance_id,
      incident_id: row.incident_id,
      patient_ref: row.patient_ref,
      access: row.access,
      reason: row.reason,
      flagged_for_review: row.flagged_for_review,
      hash: row.hash,
    }));
  }

  /** Reads every record in ascending seq order (for chain-verification tests). */
  async listAllAscending(): Promise<StoredAuditRecord[]> {
    const result = await this.db.query<AuditRow>(
      `SELECT seq, at, user_id, ambulance_id, incident_id, patient_ref,
              access, reason, offline, flagged_for_review, prev_hash, hash
       FROM audit.access_record
       ORDER BY seq ASC`,
    );
    return result.rows.map((row) => ({
      seq: Number(row.seq),
      at: row.at instanceof Date ? row.at.toISOString() : new Date(row.at).toISOString(),
      user_id: row.user_id,
      ambulance_id: row.ambulance_id,
      incident_id: row.incident_id,
      patient_ref: row.patient_ref,
      access: row.access,
      reason: row.reason,
      offline: row.offline,
      flagged_for_review: row.flagged_for_review,
      prev_hash: row.prev_hash,
      hash: row.hash,
    }));
  }
}
