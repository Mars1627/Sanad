import type { LoginResponse, SessionUser } from '@rapidmed/contracts';
import { newDataKey, newKdfParams, open, passwordKey, seal, unwrapDataKey, wrapDataKey } from './crypto.js';
import type { Db, UserRecord } from './store.js';
import { userRange } from './store.js';

/**
 * Signing in on a shared ambulance tablet (US-01, SAD O-3, R-5).
 *
 * - The first sign-in on a tablet needs a signal. It makes the crew member's data
 *   key and keeps it wrapped under their password.
 * - After that, the same password unlocks the tablet with no signal, for 12 hours
 *   after the last sign-in with a signal (the life of the sign-in token).
 * - We use the password, not a short PIN (O-3 suggested one): anyone holding a lost
 *   tablet could try every 4 or 6 digit PIN against the stored key within minutes.
 */

/** A crew member who has unlocked the tablet: their token and their data key, in memory only. */
export interface Unlocked {
  user: SessionUser;
  token: string;
  expires_at: string;
  dataKey: CryptoKey;
}

export const OFFLINE_UNLOCK_HOURS = 12;

export type VaultErrorCode = 'NO_SAVED_SIGN_IN' | 'SIGNED_OUT' | 'EXPIRED' | 'WRONG_PASSWORD' | 'OLD_PASSWORD';

export class VaultError extends Error {
  constructor(
    readonly code: VaultErrorCode,
    message: string,
  ) {
    super(message);
  }
}

interface SavedSession {
  token: string;
  expires_at: string;
  user: SessionUser;
}

/** After a sign-in with a signal: open (or make) this person's data key and save the session. */
export async function saveOnlineSignIn(
  db: Db,
  login: LoginResponse,
  password: string,
  options: { iterations?: number; now?: Date } = {},
): Promise<Unlocked> {
  const now = options.now ?? new Date();
  const existing = await db.get('users', login.user.user_id);
  let record: UserRecord;
  let dataKey: CryptoKey;

  const opened = existing ? await tryUnwrap(existing, password) : null;
  if (existing && opened) {
    record = existing;
    dataKey = opened;
  } else {
    if (existing) {
      // The password changed on the server since this tablet saved the key. Without the
      // old password the old entries cannot be opened, so never drop unsent ones silently.
      if ((await pendingCount(db, existing.user_id)) > 0) {
        throw new VaultError(
          'OLD_PASSWORD',
          'This tablet holds entries locked with your previous password. Sign in with the previous password to send them first.',
        );
      }
      await forgetUser(db, existing.user_id);
    }
    const kdf = newKdfParams(options.iterations);
    dataKey = await newDataKey();
    record = {
      user_id: login.user.user_id,
      username: login.user.username.toLowerCase(),
      display_name: login.user.display_name,
      ambulance_id: login.user.ambulance_id,
      kdf,
      wrapped_key: await wrapDataKey(dataKey, await passwordKey(password, kdf)),
      session: null,
      last_online_sign_in: now.toISOString(),
    };
  }

  const saved: SavedSession = { token: login.access_token, expires_at: login.expires_at, user: login.user };
  await db.put('users', {
    ...record,
    display_name: login.user.display_name,
    ambulance_id: login.user.ambulance_id,
    session: await seal(dataKey, saved),
    last_online_sign_in: now.toISOString(),
  });
  return { ...saved, dataKey };
}

/** Unlocks with no signal, with the password this person last signed in with here. */
export async function unlockOffline(db: Db, username: string, password: string, now = new Date()): Promise<Unlocked> {
  const record = await db.getFromIndex('users', 'by_username', username.trim().toLowerCase());
  if (!record) throw new VaultError('NO_SAVED_SIGN_IN', 'You have not signed in on this tablet yet. The first sign-in needs a signal.');
  if (!record.session) throw new VaultError('SIGNED_OUT', 'You signed out on this tablet. Signing in again needs a signal.');
  const ageHours = (now.getTime() - Date.parse(record.last_online_sign_in)) / 3_600_000;
  if (ageHours > OFFLINE_UNLOCK_HOURS) {
    throw new VaultError('EXPIRED', `Your last sign-in with a signal was over ${OFFLINE_UNLOCK_HOURS} hours ago. Sign in again with a signal.`);
  }
  const dataKey = await tryUnwrap(record, password);
  if (!dataKey) throw new VaultError('WRONG_PASSWORD', 'Wrong password.');
  const saved = await open<SavedSession>(dataKey, record.session);
  return { ...saved, dataKey };
}

/** True if this is the password that wraps the person's key (for the lock screen; works offline). */
export async function checkPassword(db: Db, userId: string, password: string): Promise<boolean> {
  const record = await db.get('users', userId);
  return record !== undefined && (await tryUnwrap(record, password)) !== null;
}

/** Entries this person made here that the engine has not stored yet. */
export async function pendingCount(db: Db, userId: string): Promise<number> {
  const stream = await db.get('streams', userId);
  return stream ? stream.next_seq - 1 - stream.ack_seq : 0;
}

/**
 * Signing out (R-11). With nothing waiting, this person's key and data are deleted
 * from the tablet. With entries still waiting, they are kept (locked) so they go out
 * the next time this person signs in here; the app warns before that happens.
 */
export async function signOutOnTablet(db: Db, userId: string): Promise<'wiped' | 'kept'> {
  if ((await pendingCount(db, userId)) > 0) {
    const record = await db.get('users', userId);
    if (record) await db.put('users', { ...record, session: null });
    return 'kept';
  }
  await forgetUser(db, userId);
  return 'wiped';
}

/** Deletes a person's key, entries and notes. Their numbering (streams) stays, so numbers are never reused. */
async function forgetUser(db: Db, userId: string): Promise<void> {
  const tx = db.transaction(['users', 'entries', 'case_notes'], 'readwrite');
  await Promise.all([
    tx.objectStore('users').delete(userId),
    tx.objectStore('entries').delete(userRange(userId)),
    tx.objectStore('case_notes').delete(IDBKeyRange.bound([userId, ''], [userId, '￿'])),
    tx.done,
  ]);
}

async function tryUnwrap(record: UserRecord, password: string): Promise<CryptoKey | null> {
  try {
    return await unwrapDataKey(record.wrapped_key, await passwordKey(password, record.kdf));
  } catch {
    return null;
  }
}
