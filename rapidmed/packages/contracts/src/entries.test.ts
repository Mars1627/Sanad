import { describe, expect, it } from 'vitest';
import { implausibleFields, OutboxEntry, PostEntriesRequest, VitalSigns } from './entries.js';

const incidentId = '6f1c1d3e-7a4b-4c3d-9e2f-1a2b3c4d5e6f';
const deviceId = '0b7e7a52-3c1e-4f0a-8a55-2f7c9d1e4b60';

function vitalsEntry(seq: number, values: Record<string, number> = { heart_rate: 88 }) {
  return {
    entry_id: crypto.randomUUID(),
    seq,
    incident_id: incidentId,
    recorded_at: '2026-12-08T10:00:00.000Z',
    kind: 'vitals' as const,
    payload: { values },
  };
}

describe('VitalSigns', () => {
  it('accepts a full set of normal values', () => {
    const result = VitalSigns.safeParse({ heart_rate: 88, systolic_bp: 120, diastolic_bp: 80, resp_rate: 16, spo2: 98 });
    expect(result.success).toBe(true);
  });

  it('accepts a partial set, because a crew may only have some readings', () => {
    expect(VitalSigns.safeParse({ spo2: 94 }).success).toBe(true);
  });

  it('refuses an empty set', () => {
    expect(VitalSigns.safeParse({}).success).toBe(false);
  });

  it('refuses impossible values', () => {
    expect(VitalSigns.safeParse({ heart_rate: -5 }).success).toBe(false);
    expect(VitalSigns.safeParse({ spo2: 101 }).success).toBe(false);
    expect(VitalSigns.safeParse({ heart_rate: 72.5 }).success).toBe(false);
  });

  it('refuses a diastolic pressure at or above the systolic one', () => {
    expect(VitalSigns.safeParse({ systolic_bp: 90, diastolic_bp: 95 }).success).toBe(false);
  });
});

describe('implausibleFields', () => {
  it('lists values that are possible but unusual, so the app can ask the crew to check them', () => {
    expect(implausibleFields({ heart_rate: 240, spo2: 98 })).toEqual(['heart_rate']);
    expect(implausibleFields({ heart_rate: 88, spo2: 65 })).toEqual(['spo2']);
    expect(implausibleFields({ heart_rate: 88 })).toEqual([]);
  });
});

describe('OutboxEntry', () => {
  it('reads each kind by its payload', () => {
    expect(OutboxEntry.safeParse(vitalsEntry(1)).success).toBe(true);
    expect(
      OutboxEntry.safeParse({ ...vitalsEntry(2), kind: 'triage', payload: { level: 2 } }).success,
    ).toBe(true);
    expect(
      OutboxEntry.safeParse({ ...vitalsEntry(3), kind: 'triage', payload: { level: 7 } }).success,
    ).toBe(false);
    expect(
      OutboxEntry.safeParse({ ...vitalsEntry(4), kind: 'unknown', payload: {} }).success,
    ).toBe(false);
  });

  it('needs a client-made UUID as entry_id and incident_id', () => {
    expect(OutboxEntry.safeParse({ ...vitalsEntry(1), incident_id: 'inc-1' }).success).toBe(false);
  });
});

describe('PostEntriesRequest', () => {
  it('accepts entries in seq order with no gaps', () => {
    const body = { device_id: deviceId, entries: [vitalsEntry(4), vitalsEntry(5), vitalsEntry(6)] };
    expect(PostEntriesRequest.safeParse(body).success).toBe(true);
  });

  it('refuses entries out of order or with a gap', () => {
    expect(
      PostEntriesRequest.safeParse({ device_id: deviceId, entries: [vitalsEntry(2), vitalsEntry(1)] }).success,
    ).toBe(false);
    expect(
      PostEntriesRequest.safeParse({ device_id: deviceId, entries: [vitalsEntry(1), vitalsEntry(3)] }).success,
    ).toBe(false);
  });

  it('refuses an empty batch and a batch over 100 entries', () => {
    expect(PostEntriesRequest.safeParse({ device_id: deviceId, entries: [] }).success).toBe(false);
    const many = Array.from({ length: 101 }, (_, i) => vitalsEntry(i + 1));
    expect(PostEntriesRequest.safeParse({ device_id: deviceId, entries: many }).success).toBe(false);
  });
});
