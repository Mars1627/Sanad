import { FIRST_PREV_HASH, hashRecord, type StoredAuditRecord, verifyChain } from './audit-hash.js';

function makeChain(count: number): StoredAuditRecord[] {
  const rows: StoredAuditRecord[] = [];
  let prev = FIRST_PREV_HASH;
  for (let seq = 1; seq <= count; seq += 1) {
    const base = {
      seq,
      at: `2026-12-07T10:00:0${seq}.000Z`,
      user_id: 'u-paramedic1',
      ambulance_id: 'amb-01',
      incident_id: '11111111-1111-4111-8111-111111111111',
      patient_ref: 'P-1029',
      access: 'break_glass' as const,
      reason: `Emergency #${seq}`,
      offline: false,
      flagged_for_review: true,
    };
    const hash = hashRecord(prev, base);
    rows.push({ ...base, prev_hash: prev, hash });
    prev = hash;
  }
  return rows;
}

describe('Audit hash chain', () => {
  it('verifies an intact multi-record chain', () => {
    const chain = makeChain(3);
    expect(verifyChain(chain)).toEqual({ ok: true });
    expect(chain[0]!.prev_hash).toBe(FIRST_PREV_HASH);
    expect(chain[1]!.prev_hash).toBe(chain[0]!.hash);
    expect(chain[2]!.prev_hash).toBe(chain[1]!.hash);
  });

  it('detects tampering when any field on an older row is changed', () => {
    const chain = makeChain(3);
    chain[1] = { ...chain[1]!, reason: 'Tampered reason' };
    const result = verifyChain(chain);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.brokenAtSeq).toBe(2);
  });

  it('detects a deleted row in the middle of the chain', () => {
    const chain = makeChain(3);
    const withGap = [chain[0]!, chain[2]!];
    const result = verifyChain(withGap);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.brokenAtSeq).toBe(3);
  });
});
