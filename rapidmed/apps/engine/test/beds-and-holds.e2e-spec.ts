import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { DEMO_HOSPITALS } from '../src/modules/reservation/demo-hospitals.js';
import { authorized, hasDatabase, signIn, startTestEngine, type TestEngine } from './support/engine.js';
import { openEventStream } from './support/events.js';
import { type FakeMaps, startFakeMaps } from './support/fake-maps.js';

/**
 * Feature 1 against a real database and the fake maps service: ranking (US-03),
 * holding a bed (US-05, ADR-002), the last-bed race (QAS-4), releasing, expiry
 * (US-09) and the coordinator's beds (US-06).
 */
const DOWNTOWN = { lat: 31.2001, lon: 29.9187 };
/** Tahrir Square, the Cairo demo point. */
const TAHRIR = { lat: 30.0444, lon: 31.2357 };
const QAS4_RUNS = Number(process.env.QAS4_RUNS ?? 1000);

interface Answer {
  status: number;
  body: Record<string, unknown>;
  ms: number;
}

describe.skipIf(!hasDatabase)('Beds, holds and ranking (integration)', () => {
  let engine: TestEngine;
  let maps: FakeMaps;
  const tokens: Record<string, string> = {};
  let coordinator1Cookie = '';

  beforeAll(async () => {
    maps = await startFakeMaps();
    engine = await startTestEngine({ ROUTES_BASE_URL: maps.url, HOLD_SWEEP_MS: '200' });
    for (const name of ['paramedic1', 'paramedic2', 'paramedic3', 'coordinator1', 'coordinator2', 'supervisor1']) {
      const session = await signIn(engine.baseUrl, name);
      tokens[name] = session.token;
      if (name === 'coordinator1') coordinator1Cookie = session.cookie!;
    }
  });

  afterAll(async () => {
    await engine?.close();
    await maps?.close();
  });

  async function call(method: string, path: string, token: string, body?: unknown, headers: Record<string, string> = {}): Promise<Answer> {
    const started = performance.now();
    const response = await fetch(`${engine.baseUrl}/api/v1${path}`, {
      method,
      headers: authorized(token, headers),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : {}, ms: performance.now() - started };
  }

  const rank = (token: string, body: unknown) => call('POST', '/destinations', token, body);
  const reserve = (token: string, body: unknown, key: string = randomUUID()) => call('POST', '/reservations', token, body, { 'idempotency-key': key });
  const release = (token: string, id: string) => call('POST', `/reservations/${id}/release`, token);
  const capacity = (token: string, hospitalId: string) => call('GET', `/hospitals/${hospitalId}/capacity`, token);
  const setAvailable = (token: string, hospitalId: string, bedType: string, available: number) =>
    call('PUT', `/hospitals/${hospitalId}/capacity`, token, { bed_type: bedType, available });
  const held = async (hospitalId: string, bedType: string, token: string) => {
    const beds = (await capacity(token, hospitalId)).body.beds as Array<{ bed_type: string; held: number; available: number }>;
    return beds.find((bed) => bed.bed_type === bedType)!;
  };

  it('ranks the top three hospitals with a free bed, live from the maps service (US-03)', async () => {
    const answer = await rank(tokens.paramedic1!, { incident_id: randomUUID(), location: DOWNTOWN, bed_type: 'general' });
    expect(answer.status).toBe(200);
    const hospitals = answer.body.hospitals as Array<{ hospital_id: string; travel_time_s: number; estimated: boolean; free_beds: number }>;
    expect(hospitals).toHaveLength(3);
    expect(answer.body.estimated).toBe(false);
    expect(hospitals.map((h) => h.hospital_id)).toEqual(['h-02', 'h-11', 'h-01']);
    expect(hospitals.every((h) => !h.estimated && h.free_beds > 0)).toBe(true);
    expect(hospitals[0]!.travel_time_s).toBeLessThan(hospitals[2]!.travel_time_s);
    // One call of at most 8 elements (the nearest 8 by straight line).
    expect((await maps.stats()).elements).toBeLessThanOrEqual(8);
  });


  it('ranks from where the crew is: from Tahrir Square it offers Cairo hospitals, with both Cairo coordinators', async () => {
    const answer = await rank(tokens.paramedic1!, { incident_id: randomUUID(), location: TAHRIR, bed_type: 'general' });
    expect(answer.status).toBe(200);
    const hospitals = answer.body.hospitals as Array<{ hospital_id: string; estimated: boolean }>;
    expect(hospitals).toHaveLength(3);
    const cairo = new Set(DEMO_HOSPITALS.slice(25).map((h) => h.hospital_id));
    expect(hospitals.every((h) => cairo.has(h.hospital_id) && !h.estimated)).toBe(true);
    expect(hospitals.map((h) => h.hospital_id)).toEqual(expect.arrayContaining(['h-26', 'h-27']));
    const coordinator3 = await signIn(engine.baseUrl, 'coordinator3');
    expect((await call('GET', '/hospitals/h-26/incoming', coordinator3.token)).status).toBe(200);
  });
  it('holds a bed: 201, one more held, and the hospital sees the patient coming with an arrival time (US-05, US-07)', async () => {
    const stream = await openEventStream(engine.baseUrl, coordinator1Cookie);
    try {
      const incident = randomUUID();
      await rank(tokens.paramedic1!, { incident_id: incident, location: DOWNTOWN, bed_type: 'general' });
      const before = await held('h-01', 'general', tokens.coordinator1!);
      const answer = await reserve(tokens.paramedic1!, { incident_id: incident, hospital_id: 'h-01', bed_type: 'general', location: DOWNTOWN });
      expect(answer.status).toBe(201);
      expect(answer.body).toMatchObject({ incident_id: incident, hospital_id: 'h-01', bed_type: 'general', status: 'held' });
      expect(answer.body.reservation_id).toMatch(/^r-[0-9a-f]{12}$/);
      expect((await held('h-01', 'general', tokens.coordinator1!)).held).toBe(before.held + 1);

      await stream.waitFor((e) => e.type === 'reservation.changed' && (e.data as { incident_id: string }).incident_id === incident);
      const incoming = await call('GET', '/hospitals/h-01/incoming', tokens.coordinator1!);
      const patient = (incoming.body.patients as Array<Record<string, unknown>>).find((p) => p.incident_id === incident)!;
      expect(patient.eta_estimated).toBe(false);
      const minutesAway = (Date.parse(patient.eta as string) - Date.now()) / 60_000;
      expect(minutesAway).toBeGreaterThan(2);
      expect(minutesAway).toBeLessThan(15);
      // The hold lasts until the arrival plus 30 minutes.
      expect(Date.parse(answer.body.expires_at as string) - Date.parse(patient.eta as string)).toBe(30 * 60_000);
    } finally {
      stream.close();
    }
  });

  it('answers a retry with the same key with the same hold, and holds nothing more', async () => {
    const key = randomUUID();
    const body = { incident_id: randomUUID(), hospital_id: 'h-01', bed_type: 'general' };
    const first = await reserve(tokens.paramedic1!, body, key);
    const heldAfterFirst = (await held('h-01', 'general', tokens.coordinator1!)).held;
    const retry = await reserve(tokens.paramedic1!, body, key);
    expect(retry.status).toBe(201);
    expect(retry.body).toEqual(first.body);
    expect((await held('h-01', 'general', tokens.coordinator1!)).held).toBe(heldAfterFirst);
  });

  it('refuses a key that was used for a different request', async () => {
    const key = randomUUID();
    await reserve(tokens.paramedic1!, { incident_id: randomUUID(), hospital_id: 'h-01', bed_type: 'general' }, key);
    const reused = await reserve(tokens.paramedic1!, { incident_id: randomUUID(), hospital_id: 'h-01', bed_type: 'general' }, key);
    expect(reused.status).toBe(400);
    expect(reused.body.code).toBe('VALIDATION_FAILED');
    const otherCrew = await reserve(tokens.paramedic3!, { incident_id: randomUUID(), hospital_id: 'h-01', bed_type: 'general' }, key);
    expect(otherCrew.status).toBe(400);
  });

  it('needs an Idempotency-Key, and a hospital that exists', async () => {
    const noKey = await call('POST', '/reservations', tokens.paramedic1!, { incident_id: randomUUID(), hospital_id: 'h-01', bed_type: 'general' });
    expect(noKey.status).toBe(400);
    const unknown = await reserve(tokens.paramedic1!, { incident_id: randomUUID(), hospital_id: 'h-99', bed_type: 'general' });
    expect(unknown.status).toBe(404);
  });

  it(
    `gives the last bed to exactly one of two crews, with one retry, ${QAS4_RUNS} times (QAS-4)`,
    async () => {
      // Hospital 2 has one resuscitation bay, so every run races for the last bed.
      expect((await setAvailable(tokens.coordinator2!, 'h-02', 'resuscitation', 1)).status).toBe(200);
      let doubleHolds = 0;
      let extraHolds = 0;
      const loserMs: number[] = [];

      for (let run = 0; run < QAS4_RUNS; run++) {
        const keyA = randomUUID();
        const a = { incident_id: randomUUID(), hospital_id: 'h-02', bed_type: 'resuscitation', location: DOWNTOWN };
        const b = { incident_id: randomUUID(), hospital_id: 'h-02', bed_type: 'resuscitation', location: DOWNTOWN };
        const [answerA, answerB, retryA] = await Promise.all([
          reserve(tokens.paramedic1!, a, keyA),
          reserve(tokens.paramedic3!, b),
          // Crew A's answer is lost, so its app sends the same request again.
          new Promise((resolve) => setTimeout(resolve, run % 20)).then(() => reserve(tokens.paramedic1!, a, keyA)),
        ]);

        const statuses = [answerA.status, answerB.status].sort();
        if (statuses[0] === 201 && statuses[1] === 201) doubleHolds += 1;
        expect(statuses).toEqual([201, 409]);
        expect(retryA.status).toBe(answerA.status);
        expect(retryA.body.reservation_id).toBe(answerA.body.reservation_id);

        const loser = answerA.status === 409 ? answerA : answerB;
        expect(loser.body.code).toBe('NO_BED');
        const next = loser.body.next_best_hospital as { hospital_id: string } | null;
        expect(next).not.toBeNull();
        expect(next!.hospital_id).not.toBe('h-02');
        loserMs.push(loser.ms);

        const bed = await held('h-02', 'resuscitation', tokens.coordinator2!);
        if (bed.held !== 1) extraHolds += 1;
        expect(bed.held).toBe(1);

        // Give the bed back for the next run.
        const winner = answerA.status === 201 ? { token: tokens.paramedic1!, answer: answerA } : { token: tokens.paramedic3!, answer: answerB };
        expect((await release(winner.token, winner.answer.body.reservation_id as string)).status).toBe(200);
      }

      expect(doubleHolds).toBe(0);
      expect(extraHolds).toBe(0);
      loserMs.sort((x, y) => x - y);
      const p95 = loserMs[Math.floor(loserMs.length * 0.95) - 1] ?? loserMs.at(-1)!;
      expect(p95).toBeLessThan(3000);
      console.log(`QAS-4: ${QAS4_RUNS} runs, 0 double holds, 0 extra holds; the losing crew had its next best in ${Math.round(p95)} ms (95th percentile)`);
    },
    600_000,
  );

  it('lets only the crew that holds the bed release it; a second release changes nothing', async () => {
    const body = { incident_id: randomUUID(), hospital_id: 'h-01', bed_type: 'icu' };
    const hold = await reserve(tokens.paramedic1!, body);
    expect(hold.status).toBe(201);
    const id = hold.body.reservation_id as string;
    const before = (await held('h-01', 'icu', tokens.coordinator1!)).held;

    expect((await release(tokens.paramedic3!, id)).status).toBe(403); // another ambulance
    const released = await release(tokens.paramedic2!, id); // same ambulance as paramedic1
    expect(released.status).toBe(200);
    expect(released.body.status).toBe('released');
    expect((await release(tokens.paramedic1!, id)).body.status).toBe('released');
    expect((await held('h-01', 'icu', tokens.coordinator1!)).held).toBe(before - 1);
    expect((await release(tokens.paramedic1!, 'r-000000000000')).status).toBe(404);
  });

  it('lets a coordinator set their own beds, reports over-commitment, and tells the portal (US-06, R-9)', async () => {
    const stream = await openEventStream(engine.baseUrl, coordinator1Cookie);
    try {
      const hold = await reserve(tokens.paramedic1!, { incident_id: randomUUID(), hospital_id: 'h-01', bed_type: 'icu' });
      expect(hold.status).toBe(201);
      const lowered = await setAvailable(tokens.coordinator1!, 'h-01', 'icu', 0);
      expect(lowered.status).toBe(200);
      expect(lowered.body.over_committed).toBe(true);
      const icu = (lowered.body.beds as Array<{ bed_type: string; available: number; updated_by: string }>).find((b) => b.bed_type === 'icu')!;
      expect(icu).toMatchObject({ available: 0, updated_by: 'coordinator1' });
      await stream.waitFor((e) => e.type === 'capacity.changed' && (e.data as { hospital_id: string }).hospital_id === 'h-01');

      // No free ICU bed now, so a hold there answers 409 with the next best.
      const full = await reserve(tokens.paramedic1!, { incident_id: randomUUID(), hospital_id: 'h-01', bed_type: 'icu', location: DOWNTOWN });
      expect(full.status).toBe(409);
      expect((full.body.next_best_hospital as { hospital_id: string }).hospital_id).not.toBe('h-01');

      expect((await setAvailable(tokens.coordinator1!, 'h-01', 'icu', 4)).body.over_committed).toBe(false);
      expect((await setAvailable(tokens.coordinator2!, 'h-01', 'icu', 9)).status).toBe(403);
      expect((await setAvailable(tokens.supervisor1!, 'h-01', 'icu', 9)).status).toBe(403);
      expect((await capacity(tokens.supervisor1!, 'h-01')).status).toBe(200);
      const all = await call('GET', '/hospitals', tokens.supervisor1!);
      expect((all.body.hospitals as unknown[]).length).toBe(DEMO_HOSPITALS.length);
    } finally {
      stream.close();
    }
  });

  it('releases a hold whose time is up, and tells the hospital (US-09)', async () => {
    const stream = await openEventStream(engine.baseUrl, coordinator1Cookie);
    const db = new pg.Client({ connectionString: engine.databaseUrl });
    await db.connect();
    try {
      const hold = await reserve(tokens.paramedic1!, { incident_id: randomUUID(), hospital_id: 'h-01', bed_type: 'general' });
      const id = hold.body.reservation_id as string;
      const before = (await held('h-01', 'general', tokens.coordinator1!)).held;
      await db.query(`UPDATE reservation.reservation SET expires_at = now() - interval '1 second' WHERE reservation_id = $1`, [id]);

      const event = await stream.waitFor(
        (e) => e.type === 'reservation.changed' && (e.data as { reservation_id: string; status: string }).reservation_id === id && (e.data as { status: string }).status === 'expired',
        5000,
      );
      expect(event).toBeDefined();
      expect((await held('h-01', 'general', tokens.coordinator1!)).held).toBe(before - 1);
      const incoming = await call('GET', '/hospitals/h-01/incoming', tokens.coordinator1!);
      expect((incoming.body.patients as Array<{ reservation_id: string }>).some((p) => p.reservation_id === id)).toBe(false);
    } finally {
      stream.close();
      await db.end();
    }
  });
});
