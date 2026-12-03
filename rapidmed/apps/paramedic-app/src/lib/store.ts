import { type DBSchema, type IDBPDatabase, openDB } from 'idb';
import type { KdfParams, Sealed } from './crypto.js';

/**
 * The tablet's own database (IndexedDB), as SAD Section 3.5 lists it: the outbox
 * (`entries` and `streams`) and the per-user wrapped keys (`users`).
 * Everything about a patient is sealed with that crew member's data key; only
 * numbers that the sync needs (who, which entry number) are stored in the clear.
 */
export interface RapidMedDb extends DBSchema {
  /** This tablet's ID, made once (sent with every batch so the engine can number per tablet). */
  meta: {
    key: string;
    value: { key: 'device'; device_id: string; created_at: string };
  };
  /** One row per crew member who has signed in on this tablet. */
  users: {
    key: string;
    value: UserRecord;
    indexes: { by_username: string };
  };
  /**
   * Every entry a crew member made on this tablet, numbered 1, 2, 3 ... per person.
   * Entries above the stream's ack_seq are the outbox: not yet stored by the engine.
   */
  entries: {
    key: [string, number];
    value: EntryRecord;
  };
  /** Numbering per crew member: next number to give, and the engine's last ack_seq. */
  streams: {
    key: string;
    value: StreamRecord;
  };
  /** What the crew chose online for a case (for example the reserved hospital), sealed. */
  case_notes: {
    key: [string, string];
    value: { user_id: string; incident_id: string; sealed: Sealed };
  };
}

export interface UserRecord {
  user_id: string;
  /** Lower case, as the engine stores it. */
  username: string;
  display_name: string;
  ambulance_id: string | null;
  kdf: KdfParams;
  /** The data key, wrapped by a key made from the password. */
  wrapped_key: Sealed;
  /** The sign-in token and its expiry, sealed. Null after signing out. */
  session: Sealed | null;
  /** Offline unlock works for 12 hours after this (SAD O-3). */
  last_online_sign_in: string;
}

export interface EntryRecord {
  user_id: string;
  seq: number;
  entry_id: string;
  /** The entry without its number: incident_id, kind, recorded_at, payload. */
  sealed: Sealed;
}

export interface StreamRecord {
  user_id: string;
  /** Never goes back, even after signing out: the engine would skip reused numbers. */
  next_seq: number;
  ack_seq: number;
}

export type Db = IDBPDatabase<RapidMedDb>;

export const DB_NAME = 'rapidmed';

export function openStore(name = DB_NAME): Promise<Db> {
  return openDB<RapidMedDb>(name, 1, {
    upgrade(db) {
      db.createObjectStore('meta', { keyPath: 'key' });
      db.createObjectStore('users', { keyPath: 'user_id' }).createIndex('by_username', 'username', { unique: true });
      db.createObjectStore('entries', { keyPath: ['user_id', 'seq'] });
      db.createObjectStore('streams', { keyPath: 'user_id' });
      db.createObjectStore('case_notes', { keyPath: ['user_id', 'incident_id'] });
    },
  });
}

/** This tablet's ID. Made on first use; lost only if the browser clears the whole store. */
export async function deviceId(db: Db): Promise<string> {
  const existing = await db.get('meta', 'device');
  if (existing) return existing.device_id;
  const record = { key: 'device' as const, device_id: crypto.randomUUID(), created_at: new Date().toISOString() };
  await db.put('meta', record);
  return record.device_id;
}

/** All entries of one person, in number order (the range covers every seq). */
export function userRange(userId: string, fromSeq = 1): IDBKeyRange {
  return IDBKeyRange.bound([userId, fromSeq], [userId, Number.MAX_SAFE_INTEGER]);
}
