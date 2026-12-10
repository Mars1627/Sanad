import { createHash } from 'node:crypto';

/** Prev hash of the very first audit record in the chain (64 hex zeros). */
export const FIRST_PREV_HASH = '0'.repeat(64);

export interface HashableAuditRecord {
  seq: number;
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

export interface StoredAuditRecord extends HashableAuditRecord {
  prev_hash: string;
  hash: string;
}

/**
 * Computes the SHA-256 hex digest of an audit record linked to `prevHash`.
 * Any change to any field—or removing/reordering a row—breaks the chain.
 */
export function hashRecord(prevHash: string, record: HashableAuditRecord): string {
  const canonical = JSON.stringify([
    prevHash,
    record.seq,
    record.at,
    record.user_id,
    record.ambulance_id,
    record.incident_id,
    record.patient_ref,
    record.access,
    record.reason,
    record.offline,
    record.flagged_for_review,
  ]);
  return createHash('sha256').update(canonical).digest('hex');
}

export type ChainCheck = { ok: true } | { ok: false; brokenAtSeq: number; reason: string };

/** Verifies an ascending sequence of stored audit records from seq 1 onward. */
export function verifyChain(records: StoredAuditRecord[]): ChainCheck {
  let expectedPrev = FIRST_PREV_HASH;
  let expectedSeq = 1;

  for (const record of records) {
    if (record.seq !== expectedSeq) {
      return { ok: false, brokenAtSeq: record.seq, reason: `Expected seq ${expectedSeq}, found ${record.seq}.` };
    }
    if (record.prev_hash !== expectedPrev) {
      return { ok: false, brokenAtSeq: record.seq, reason: `prev_hash mismatch at seq ${record.seq}.` };
    }
    const expectedHash = hashRecord(expectedPrev, record);
    if (record.hash !== expectedHash) {
      return { ok: false, brokenAtSeq: record.seq, reason: `hash mismatch at seq ${record.seq}.` };
    }
    expectedPrev = record.hash;
    expectedSeq += 1;
  }

  return { ok: true };
}
