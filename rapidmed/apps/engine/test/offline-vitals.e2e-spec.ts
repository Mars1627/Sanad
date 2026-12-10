import { randomUUID } from 'node:crypto';
import { IncomingResponse, type OutboxEntry, PostEntriesResponse } from '@rapidmed/contracts';
import { PATIENT_SUMMARY_PORT, type PatientSummaryPort } from '../src/adapters/sanad-client/index.js';
import { authorized, hasDatabase, signIn, startTestEngine, type TestEngine } from './support/engine.js';
import { openEventStream } from './support/events.js';

/**
 * Feature 3 end to end: offline vital signs (US-02, ASR-2, QAS-1) and the
 * hospital's incoming list with live updates (US-07), against a real database.
 */
describe.skipIf(!hasDatabase)('Offline vital signs and the incoming list (integration)', () => {
  let engine: TestEngine;
  let paramedic1: string;
  let paramedic2: string;
  let coordinator1: { token: string; cookie: string };

  beforeAll(async () => {
    engine = await startTestEngine();
    paramedic1 = (await signIn(engine.baseUrl, 'paramedic1')).token;
    paramedic2 = (await signIn(engine.baseUrl, 'paramedic2')).token;
    const c = await signIn(engine.baseUrl, 'coordinator1');
    coordinator1 = { token: c.token, cookie: c.cookie! };
  });

  afterAll(async () => {
    await engine?.close();
  });

  /** Builds entries the way the app does: numbered from `firstSeq`, one incident. */
  function entries(firstSeq: number, incidentId: string, kinds: Array<Omit<OutboxEntry, 'entry_id' | 'seq' | 'incident_id' | 'recorded_at'>>, minute = 0): OutboxEntry[] {
    return kinds.map((kind, i) => ({
      entry_id: randomUUID(),
      seq: firstSeq + i,
      incident_id: incidentId,
      recorded_at: new Date(Date.UTC(2026, 11, 8, 10, minute + i)).toISOString(),
      ...kind,
    })) as OutboxEntry[];
  }

  async function post(token: string, deviceId: string, batch: OutboxEntry[]) {
    const response = await fetch(`${engine.baseUrl}/api/v1/entries`, {
      method: 'POST',
      headers: authorized(token),
      body: JSON.stringify({ device_id: deviceId, entries: batch }),
    });
    return { status: response.status, body: (await response.json()) as unknown };
  }

  const vitals = (heart_rate: number) => ({ kind: 'vitals' as const, payload: { values: { heart_rate, spo2: 95 } } });

  it('stores a batch once: sending the same batch again stores nothing new', async () => {
    const device = randomUUID();
    const batch = entries(1, randomUUID(), [{ kind: 'incident_opened', payload: {} }, vitals(110), vitals(112)]);

    const first = await post(paramedic1, device, batch);
    expect(first.status).toBe(200);
    expect(PostEntriesResponse.parse(first.body)).toEqual({ ack_seq: 3, applied: 3, skipped: 0 });

    const again = await post(paramedic1, device, batch);
    expect(again.body).toEqual({ ack_seq: 3, applied: 0, skipped: 3 });
  });

  it('stores only the new part of a batch that overlaps what is stored', async () => {
    const device = randomUUID();
    const incident = randomUUID();
    const all = entries(1, incident, [{ kind: 'incident_opened', payload: {} }, vitals(100), vitals(101), vitals(102), vitals(103)]);

    await post(paramedic1, device, all.slice(0, 3));
    expect((await post(paramedic1, device, all.slice(1))).body).toEqual({ ack_seq: 5, applied: 2, skipped: 2 });
  });

  it('stores a batch sent twice at the same moment only once', async () => {
    const device = randomUUID();
    const batch = entries(1, randomUUID(), [{ kind: 'incident_opened', payload: {} }, vitals(90), vitals(91), vitals(92)]);

    const [a, b] = await Promise.all([post(paramedic1, device, batch), post(paramedic1, device, batch)]);
    const results = [a.body, b.body] as Array<{ applied: number; skipped: number; ack_seq: number }>;
    expect(results.map((r) => r.applied).sort()).toEqual([0, 4]);
    expect(results.every((r) => r.ack_seq === 4)).toBe(true);
  });

  it('numbers entries per crew member, so two people on one tablet never block each other (R-11)', async () => {
    const sharedTablet = randomUUID();
    await post(paramedic1, sharedTablet, entries(1, randomUUID(), [{ kind: 'incident_opened', payload: {} }, vitals(120)]));

    const second = await post(paramedic2, sharedTablet, entries(1, randomUUID(), [{ kind: 'incident_opened', payload: {} }]));
    expect(second.body).toEqual({ ack_seq: 1, applied: 1, skipped: 0 });
  });

  it('accepts a tablet whose numbering this engine has never seen, so a reset server never stops it', async () => {
    const result = await post(paramedic1, randomUUID(), entries(57, randomUUID(), [{ kind: 'incident_opened', payload: {} }, vitals(88)]));
    expect(result.body).toEqual({ ack_seq: 58, applied: 2, skipped: 0 });
  });

  it('accepts a summary read offline, for the audit (R-5)', async () => {
    const result = await post(
      paramedic1,
      randomUUID(),
      entries(1, randomUUID(), [
        { kind: 'incident_opened', payload: {} },
        { kind: 'summary_read', payload: { patient_ref: 'P-1029', access: 'break_glass', reason: 'Unconscious patient' } },
      ]),
    );
    expect(result.body).toEqual({ ack_seq: 2, applied: 2, skipped: 0 });
  });

  it('wipes the patient summary when the case is handed over, once (ADR-005)', async () => {
    const sanad = engine.app.get<PatientSummaryPort>(PATIENT_SUMMARY_PORT, { strict: false });
    const handOver = vi.spyOn(sanad, 'handOver');
    try {
      const device = randomUUID();
      const incident = randomUUID();
      const batch = entries(1, incident, [{ kind: 'incident_opened', payload: {} }, vitals(98), { kind: 'handover', payload: { hospital_id: 'h-01' } }]);

      expect((await post(paramedic1, device, batch)).body).toEqual({ ack_seq: 3, applied: 3, skipped: 0 });
      expect(handOver).toHaveBeenCalledTimes(1);
      expect(handOver).toHaveBeenCalledWith(expect.anything(), incident);

      // The same batch again stores nothing new, so nothing is wiped twice.
      expect((await post(paramedic1, device, batch)).body).toEqual({ ack_seq: 3, applied: 0, skipped: 3 });
      // Another ambulance's crew cannot hand this case over (paramedic3 is on amb-02).
      const otherCrew = (await signIn(engine.baseUrl, 'paramedic3')).token;
      expect((await post(otherCrew, randomUUID(), entries(1, incident, [{ kind: 'handover', payload: {} }], 30))).body).toEqual({
        ack_seq: 1,
        applied: 0,
        skipped: 1,
      });
      expect(handOver).toHaveBeenCalledTimes(1);
    } finally {
      handOver.mockRestore();
    }
  });

  it("never lets a crew change another ambulance's case, and never stops its tablet for it", async () => {
    const incident = randomUUID();
    await fetch(`${engine.baseUrl}/api/v1/reservations`, {
      method: 'POST',
      headers: authorized(paramedic1, { 'idempotency-key': randomUUID() }),
      body: JSON.stringify({ incident_id: incident, hospital_id: 'h-01', bed_type: 'general' }),
    });
    await post(paramedic1, randomUUID(), entries(1, incident, [{ kind: 'incident_opened', payload: {} }, { kind: 'triage', payload: { level: 2 } }, vitals(100)]));

    // paramedic3 is on ambulance amb-02.
    const otherCrew = (await signIn(engine.baseUrl, 'paramedic3')).token;
    const attempt = await post(otherCrew, randomUUID(), entries(1, incident, [{ kind: 'triage', payload: { level: 5 } }, vitals(40)], 30));
    expect(attempt.body).toEqual({ ack_seq: 2, applied: 0, skipped: 2 });

    const list = IncomingResponse.parse(
      await (await fetch(`${engine.baseUrl}/api/v1/hospitals/h-01/incoming`, { headers: authorized(coordinator1.token) })).json(),
    );
    const patient = list.patients.find((p) => p.incident_id === incident)!;
    expect(patient.triage_level).toBe(2);
    expect(patient.vitals.map((v) => v.values.heart_rate)).toEqual([100]);
  });

  it('refuses entries from other roles and batches with a gap', async () => {
    const batch = entries(1, randomUUID(), [{ kind: 'incident_opened', payload: {} }]);
    expect((await post(coordinator1.token, randomUUID(), batch)).status).toBe(403);

    const gapped = entries(1, randomUUID(), [{ kind: 'incident_opened', payload: {} }, vitals(100), vitals(101)]);
    gapped[2]!.seq = 5;
    const refused = await post(paramedic1, randomUUID(), gapped);
    expect(refused.status).toBe(400);
    expect(refused.body).toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it("shows the incoming patient with triage and the newest vital signs to that hospital only (US-07), live", async () => {
    const incident = randomUUID();
    const device = randomUUID();
    const stream = await openEventStream(engine.baseUrl, coordinator1.cookie);
    try {
      await stream.waitFor((e) => e.type === 'ready');

      // The crew reserves a bed at Hospital 1 (Reservation is still a stub here).
      const reserve = await fetch(`${engine.baseUrl}/api/v1/reservations`, {
        method: 'POST',
        headers: authorized(paramedic1, { 'idempotency-key': randomUUID() }),
        body: JSON.stringify({ incident_id: incident, hospital_id: 'h-01', bed_type: 'resuscitation' }),
      });
      expect(reserve.status).toBe(201);
      await stream.waitFor((e) => e.type === 'reservation.changed' && (e.data as { incident_id: string }).incident_id === incident);

      // Then their entries arrive: opened, triage 2, six readings and a correction of the last one.
      const batch = entries(1, incident, [
        { kind: 'incident_opened', payload: {} },
        { kind: 'triage', payload: { level: 2 } },
        vitals(101),
        vitals(102),
        vitals(103),
        vitals(104),
        vitals(105),
        vitals(250),
      ]);
      const wrong = batch.at(-1)!;
      batch.push(...entries(9, incident, [{ kind: 'vitals', payload: { values: { heart_rate: 106, spo2: 95 }, supersedes: wrong.entry_id } }], 20));
      expect((await post(paramedic1, device, batch)).body).toEqual({ ack_seq: 9, applied: 9, skipped: 0 });

      // The coordinator's portal hears about it through the outbox, with the ID only (C8).
      const changed = await stream.waitFor((e) => e.type === 'incident.changed' && (e.data as { incident_id: string }).incident_id === incident);
      expect(changed.data).toEqual({ incident_id: incident });
      expect(changed.id).toMatch(/^\d+$/);

      const response = await fetch(`${engine.baseUrl}/api/v1/hospitals/h-01/incoming`, { headers: authorized(coordinator1.token) });
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      const list = IncomingResponse.parse(await response.json());
      const patient = list.patients.find((p) => p.incident_id === incident)!;
      expect(patient).toMatchObject({ ambulance_id: 'amb-01', triage_level: 2, bed_type: 'resuscitation', reservation_status: 'held' });
      expect(patient.opened_at).toBe('2026-12-08T10:00:00.000Z');
      // Newest first, at most five, and the corrected reading (250) is gone.
      expect(patient.vitals.map((v) => v.values.heart_rate)).toEqual([106, 105, 104, 103, 102]);
    } finally {
      stream.close();
    }

    const otherHospital = await signIn(engine.baseUrl, 'coordinator2');
    expect((await fetch(`${engine.baseUrl}/api/v1/hospitals/h-01/incoming`, { headers: authorized(otherHospital.token) })).status).toBe(403);
    const supervisor = await signIn(engine.baseUrl, 'supervisor1');
    expect((await fetch(`${engine.baseUrl}/api/v1/hospitals/h-01/incoming`, { headers: authorized(supervisor.token) })).status).toBe(200);
  });
});
