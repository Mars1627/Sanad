import { freshDb, login, signedIn } from '../test/helpers.js';
import { appendEntry } from './outbox.js';
import { checkPassword, pendingCount, saveOnlineSignIn, signOutOnTablet, unlockOffline, VaultError } from './vault.js';

describe('signing in on a shared tablet', () => {
  it('unlocks with no signal after one sign-in with a signal, with the same password', async () => {
    const db = await freshDb();
    const online = await signedIn(db, 'paramedic1', 'secret-1');
    const offline = await unlockOffline(db, 'Paramedic1', 'secret-1');
    expect(offline.user).toEqual(online.user);
    expect(offline.token).toBe(online.token);
  });

  it('refuses a wrong password, an unknown person, and an old sign-in (12 hours)', async () => {
    const db = await freshDb();
    await signedIn(db, 'paramedic1', 'secret-1');
    await expect(unlockOffline(db, 'paramedic1', 'nope')).rejects.toMatchObject({ code: 'WRONG_PASSWORD' });
    await expect(unlockOffline(db, 'paramedic9', 'secret-1')).rejects.toMatchObject({ code: 'NO_SAVED_SIGN_IN' });
    const later = new Date(Date.now() + 13 * 3_600_000);
    await expect(unlockOffline(db, 'paramedic1', 'secret-1', later)).rejects.toBeInstanceOf(VaultError);
  });

  it('keeps unsent entries locked on the tablet at sign-out, and asks for a signal next time (R-11)', async () => {
    const db = await freshDb();
    const session = await signedIn(db);
    await appendEntry(db, session, { kind: 'incident_opened', incident_id: crypto.randomUUID(), payload: {} });

    expect(await signOutOnTablet(db, session.user.user_id)).toBe('kept');
    expect(await pendingCount(db, session.user.user_id)).toBe(1);
    await expect(unlockOffline(db, 'paramedic1', 'rapidmed-demo')).rejects.toMatchObject({ code: 'SIGNED_OUT' });
    // Signing in again with a signal opens the same key, so the waiting entry can go.
    const again = await saveOnlineSignIn(db, login('paramedic1', session.user.user_id), 'rapidmed-demo', { iterations: 1000 });
    expect(await checkPassword(db, again.user.user_id, 'rapidmed-demo')).toBe(true);
  });

  it('deletes the key at sign-out when nothing is waiting, but never reuses entry numbers', async () => {
    const db = await freshDb();
    const session = await signedIn(db);
    const userId = session.user.user_id;
    await appendEntry(db, session, { kind: 'incident_opened', incident_id: crypto.randomUUID(), payload: {} });
    const tx = db.transaction('streams', 'readwrite');
    await tx.store.put({ user_id: userId, next_seq: 2, ack_seq: 1 });
    await tx.done;

    expect(await signOutOnTablet(db, userId)).toBe('wiped');
    expect(await db.get('users', userId)).toBeUndefined();
    expect(await db.count('entries')).toBe(0);
    expect(await db.get('streams', userId)).toEqual({ user_id: userId, next_seq: 2, ack_seq: 1 });
  });
});
