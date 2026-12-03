import { freshDb, signedIn } from '../test/helpers.js';
import { appendEntry, pendingBatch, readEntries } from './outbox.js';
import { openStore } from './store.js';

describe('the ordered outbox on the tablet', () => {
  it('numbers each crew member’s entries 1, 2, 3 … on their own (R-11)', async () => {
    const db = await freshDb();
    const one = await signedIn(db, 'paramedic1');
    const two = await signedIn(db, 'paramedic2');
    const incident = crypto.randomUUID();

    const seqs = [];
    seqs.push((await appendEntry(db, one, { kind: 'incident_opened', incident_id: incident, payload: {} })).seq);
    seqs.push((await appendEntry(db, two, { kind: 'incident_opened', incident_id: crypto.randomUUID(), payload: {} })).seq);
    seqs.push((await appendEntry(db, one, { kind: 'vitals', incident_id: incident, payload: { values: { heart_rate: 99 } } })).seq);
    expect(seqs).toEqual([1, 1, 2]);
    expect((await readEntries(db, one)).map((e) => e.kind)).toEqual(['incident_opened', 'vitals']);
  });

  it('stores entries sealed: no vital sign is readable in the database', async () => {
    const db = await freshDb();
    const session = await signedIn(db);
    await appendEntry(db, session, { kind: 'vitals', incident_id: crypto.randomUUID(), payload: { values: { heart_rate: 123 } } });
    const raw = JSON.stringify(await db.getAll('entries'));
    expect(raw).not.toContain('heart_rate');
    expect(raw).not.toContain('123');
  });

  it('refuses an entry the engine would refuse, before saving it', async () => {
    const db = await freshDb();
    const session = await signedIn(db);
    await expect(
      appendEntry(db, session, { kind: 'vitals', incident_id: crypto.randomUUID(), payload: { values: { systolic_bp: 80, diastolic_bp: 120 } } }),
    ).rejects.toThrow();
    expect(await db.count('entries')).toBe(0);
  });

  it('keeps saved entries when the app is closed and opened again', async () => {
    const name = `test-${crypto.randomUUID()}`;
    const db = await openStore(name);
    const session = await signedIn(db);
    await appendEntry(db, session, { kind: 'incident_opened', incident_id: crypto.randomUUID(), payload: {} });
    db.close();

    const reopened = await openStore(name);
    expect((await pendingBatch(reopened, session)).map((e) => e.seq)).toEqual([1]);
  });
});
