import { ApiError } from '../api.js';
import { FakeEngine, freshDb, signedIn } from '../test/helpers.js';
import { appendEntry, readEntries } from './outbox.js';
import { openStore } from './store.js';
import { MAX_RETRY_MS, retryDelayMs, SyncEngine, type SyncStatus } from './sync.js';
import { type Unlocked, unlockOffline } from './vault.js';

const vitals = (incident_id: string, heart_rate: number) => ({ kind: 'vitals' as const, incident_id, payload: { values: { heart_rate } } });

function syncFor(db: Awaited<ReturnType<typeof freshDb>>, session: () => Unlocked | null, engine: FakeEngine, deviceId = crypto.randomUUID()) {
  const statuses: SyncStatus[] = [];
  const sync = new SyncEngine({
    db,
    deviceId,
    session,
    send: (body, token) => engine.receive(body, token),
    onStatus: (s) => statuses.push(s),
    timers: false,
  });
  return { sync, statuses };
}

describe('sending the outbox', () => {
  it('sends every entry once, in order, in batches of up to 100', async () => {
    const db = await freshDb();
    const session = await signedIn(db);
    const engine = new FakeEngine();
    const send = vi.spyOn(engine, 'receive');
    const incident = crypto.randomUUID();
    await appendEntry(db, session, { kind: 'incident_opened', incident_id: incident, payload: {} });
    for (let i = 0; i < 249; i++) await appendEntry(db, session, vitals(incident, 60 + (i % 100)));

    const { sync, statuses } = syncFor(db, () => session, engine);
    await sync.runUntilQuiet();
    expect(engine.stored.map((e) => e.seq)).toEqual(Array.from({ length: 250 }, (_, i) => i + 1));
    expect(send).toHaveBeenCalledTimes(3);
    expect(statuses.at(-1)).toMatchObject({ state: 'idle', pending: 0 });
  });

  it('sends a batch again when the answer was lost, and the engine stores it only once', async () => {
    const db = await freshDb();
    const session = await signedIn(db);
    const engine = new FakeEngine();
    const incident = crypto.randomUUID();
    await appendEntry(db, session, { kind: 'incident_opened', incident_id: incident, payload: {} });
    await appendEntry(db, session, vitals(incident, 90));

    const { sync, statuses } = syncFor(db, () => session, engine);
    engine.loseNextAnswer = true;
    await sync.runUntilQuiet();
    expect(statuses.at(-1)).toMatchObject({ state: 'waiting', pending: 2 });
    await sync.runUntilQuiet();
    expect(engine.stored).toHaveLength(2);
    expect(statuses.at(-1)).toMatchObject({ state: 'idle', pending: 0 });
  });

  it('keeps entries while there is no signal, and tries again at least every 15 seconds', async () => {
    const db = await freshDb();
    const session = await signedIn(db);
    const engine = new FakeEngine();
    engine.online = false;
    await appendEntry(db, session, { kind: 'incident_opened', incident_id: crypto.randomUUID(), payload: {} });

    const { sync, statuses } = syncFor(db, () => session, engine);
    await sync.runUntilQuiet();
    expect(statuses.at(-1)).toMatchObject({ state: 'waiting', pending: 1 });
    expect([1, 2, 3, 4, 5, 10, 50].map(retryDelayMs)).toEqual([1000, 2000, 4000, 8000, MAX_RETRY_MS, MAX_RETRY_MS, MAX_RETRY_MS]);
  });

  it('stops and asks to sign in again when the sign-in has expired, keeping the entries', async () => {
    const db = await freshDb();
    const session = await signedIn(db);
    await appendEntry(db, session, { kind: 'incident_opened', incident_id: crypto.randomUUID(), payload: {} });
    const sync = new SyncEngine({
      db,
      deviceId: crypto.randomUUID(),
      session: () => session,
      send: async () => {
        throw new ApiError(401, null);
      },
      timers: false,
    });
    await sync.runUntilQuiet();
    expect(sync.current()).toMatchObject({ state: 'needs_sign_in', pending: 1 });
  });
});

/**
 * QAS-1 as a repeatable test: 500 entries, 20 outages, answers lost on the way back,
 * and 5 forced closures of the app. Every entry must reach the engine exactly once,
 * in order (0 lost, 0 duplicates).
 */
describe('QAS-1: offline vital signs survive outages and closures', () => {
  it('delivers 500 entries exactly once and in order', async () => {
    const name = `qas1-${crypto.randomUUID()}`;
    let db = await openStore(name);
    let session: Unlocked = await signedIn(db, 'paramedic1', 'rapidmed-demo');
    const engine = new FakeEngine();
    const deviceId = crypto.randomUUID();
    let { sync } = syncFor(db, () => session, engine, deviceId);

    let random = 42;
    const next = () => (random = (random * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648;
    const closures = new Set([100, 200, 300, 400, 450]);
    const incident = crypto.randomUUID();
    let outages = 0;

    for (let i = 1; i <= 500; i++) {
      if (i % 12 === 0 && i <= 480) {
        engine.online = !engine.online; // 20 outages of 12 entries each, then the signal stays
        if (!engine.online) outages++;
      }
      if (next() < 0.05) engine.loseNextAnswer = true;
      await appendEntry(db, session, i === 1 ? { kind: 'incident_opened', incident_id: incident, payload: {} } : vitals(incident, 50 + (i % 120)));
      if (next() < 0.5) await sync.runUntilQuiet();

      if (closures.has(i)) {
        // The app is closed mid-shift: memory is gone, only the tablet's database stays.
        sync.stop();
        db.close();
        db = await openStore(name);
        session = await unlockOffline(db, 'paramedic1', 'rapidmed-demo');
        ({ sync } = syncFor(db, () => session, engine, deviceId));
      }
    }
    // The signal is back. A real app retries on its own within 15 s; here we retry by hand.
    engine.online = true;
    let attempts = 0;
    do await sync.runUntilQuiet();
    while (sync.current().state !== 'idle' && ++attempts < 3);

    expect(outages).toBe(20);
    const local = await readEntries(db, session);
    expect(local).toHaveLength(500);
    expect(engine.stored.map((e) => e.entry_id)).toEqual(local.map((e) => e.entry_id));
    expect(new Set(engine.stored.map((e) => e.entry_id)).size).toBe(500);
    expect(sync.current()).toMatchObject({ state: 'idle', pending: 0 });
  });
});
