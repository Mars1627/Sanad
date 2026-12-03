import { planBatch } from './batch-plan.js';

const batch = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => ({ seq: from + i }));

describe('planBatch', () => {
  it('stores a first batch and acknowledges its last entry', () => {
    expect(planBatch(0, batch(1, 3))).toEqual({ apply: batch(1, 3), skipped: 0, gap: null, ackSeq: 3 });
  });

  it('skips a batch that was already stored (the answer was lost, the tablet sent it again)', () => {
    expect(planBatch(3, batch(1, 3))).toEqual({ apply: [], skipped: 3, gap: null, ackSeq: 3 });
  });

  it('stores only the new part of a batch that overlaps what is stored', () => {
    expect(planBatch(3, batch(2, 6))).toEqual({ apply: batch(4, 6), skipped: 2, gap: null, ackSeq: 6 });
  });

  it('never moves ack_seq backwards', () => {
    expect(planBatch(10, batch(4, 6)).ackSeq).toBe(10);
  });

  it('notes a gap and goes on, so a stream is never stuck waiting for entries the tablet let go', () => {
    expect(planBatch(3, batch(7, 8))).toEqual({ apply: batch(7, 8), skipped: 0, gap: { from: 4, to: 6 }, ackSeq: 8 });
  });
});
