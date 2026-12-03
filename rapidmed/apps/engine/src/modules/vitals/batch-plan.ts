/**
 * Decides what to do with one batch of outbox entries from one crew member on one
 * tablet (ADR-003, QAS-1). Pure, so the rules are easy to test:
 *
 * - An entry numbered at or below ack_seq is already stored: skip it (a safe retry).
 * - The other entries are stored, in order, and ack_seq moves to the last one.
 * - The tablet only sends entries above the ack_seq we gave it, so a gap between
 *   ack_seq and the first new entry means this server lost entries (for example a
 *   database restored from an older backup). The tablet has already let them go,
 *   so waiting for them would stop this stream for good: we note the gap and go on.
 */
export interface BatchPlan<E extends { seq: number }> {
  /** Entries to store now, in seq order. */
  apply: E[];
  /** How many entries were already stored. */
  skipped: number;
  /** Entry numbers that never arrived, or null. */
  gap: { from: number; to: number } | null;
  /** ack_seq once the batch is stored. */
  ackSeq: number;
}

/** `entries` must be in seq order with no gaps, as PostEntriesRequest checks. */
export function planBatch<E extends { seq: number }>(ackSeq: number, entries: readonly E[]): BatchPlan<E> {
  const apply = entries.filter((entry) => entry.seq > ackSeq);
  const first = apply[0];
  const last = apply.at(-1);
  return {
    apply,
    skipped: entries.length - apply.length,
    gap: first && first.seq > ackSeq + 1 ? { from: ackSeq + 1, to: first.seq - 1 } : null,
    ackSeq: last ? last.seq : ackSeq,
  };
}
