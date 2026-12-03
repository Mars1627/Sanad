import { type EntryKind, OutboxEntry, type OutboxEntryOf } from '@rapidmed/contracts';
import { open, seal } from './crypto.js';
import { type Db, type StreamRecord, userRange } from './store.js';
import type { Unlocked } from './vault.js';

/**
 * The ordered outbox on the tablet (ADR-003, ASR-2, QAS-1).
 *
 * Save before confirm: appendEntry resolves only after the entry is written to the
 * tablet's database, sealed, with its number. Only then does the screen say "Saved".
 * Closing the app, losing the signal or the battery dying after that loses nothing.
 */

/** What a screen asks to record. The outbox adds entry_id, recorded_at and the number. */
export type NewEntry = { [K in EntryKind]: Pick<OutboxEntryOf<K>, 'kind' | 'incident_id' | 'payload'> }[EntryKind];

/** An entry as stored, sealed: everything except the number, which is its key. */
type EntryBody = Omit<OutboxEntry, 'seq'>;

const emptyStream = (userId: string): StreamRecord => ({ user_id: userId, next_seq: 1, ack_seq: 0 });

export async function appendEntry(db: Db, session: Unlocked, entry: NewEntry, now = new Date()): Promise<OutboxEntry> {
  const body = { ...entry, entry_id: crypto.randomUUID(), recorded_at: now.toISOString() } as EntryBody;
  // Check it against the contract before saving: an entry the engine would refuse
  // must never get into the outbox, where it would stop every entry behind it.
  OutboxEntry.parse({ ...body, seq: 1 });
  const sealed = await seal(session.dataKey, body);

  const userId = session.user.user_id;
  const tx = db.transaction(['streams', 'entries'], 'readwrite');
  const stream = (await tx.objectStore('streams').get(userId)) ?? emptyStream(userId);
  const seq = stream.next_seq;
  await tx.objectStore('entries').add({ user_id: userId, seq, entry_id: body.entry_id, sealed });
  await tx.objectStore('streams').put({ ...stream, next_seq: seq + 1 });
  await tx.done;
  return { ...body, seq } as OutboxEntry;
}

export async function stream(db: Db, userId: string): Promise<StreamRecord> {
  return (await db.get('streams', userId)) ?? emptyStream(userId);
}

/** Every entry this person has on the tablet, opened, in number order. */
export async function readEntries(db: Db, session: Unlocked, fromSeq = 1, limit?: number): Promise<OutboxEntry[]> {
  const records = await db.getAll('entries', userRange(session.user.user_id, fromSeq), limit);
  return Promise.all(records.map(async (record) => ({ ...(await open<EntryBody>(session.dataKey, record.sealed)), seq: record.seq }) as OutboxEntry));
}

/** The oldest entries the engine has not stored yet, at most `max`, in order. */
export async function pendingBatch(db: Db, session: Unlocked, max = 100): Promise<OutboxEntry[]> {
  const { ack_seq } = await stream(db, session.user.user_id);
  return readEntries(db, session, ack_seq + 1, max);
}

/** The engine has stored everything up to ackSeq. ack_seq only ever moves forward. */
export async function markAcked(db: Db, userId: string, ackSeq: number): Promise<void> {
  const tx = db.transaction('streams', 'readwrite');
  const current = (await tx.store.get(userId)) ?? emptyStream(userId);
  if (ackSeq > current.ack_seq) await tx.store.put({ ...current, ack_seq: Math.min(ackSeq, current.next_seq - 1) });
  await tx.done;
}

/** Deletes sent entries of the given cases (for the 24 h purge after handover, R-5). */
export async function deleteSentEntries(db: Db, userId: string, entries: Array<Pick<OutboxEntry, 'seq'>>): Promise<void> {
  const { ack_seq } = await stream(db, userId);
  const tx = db.transaction('entries', 'readwrite');
  await Promise.all([...entries.filter((e) => e.seq <= ack_seq).map((e) => tx.store.delete([userId, e.seq])), tx.done]);
}
