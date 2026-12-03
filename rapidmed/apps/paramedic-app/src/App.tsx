import { useCallback, useEffect, useRef, useState } from 'react';
import { postEntries } from './api.js';
import { AppContext, type AppState } from './app-state.js';
import { useIdleLock } from './hooks/useIdleLock.js';
import { useOnline } from './hooks/useOnline.js';
import { appendEntry } from './lib/outbox.js';
import { checkStorage, type StorageHealth } from './lib/storage-check.js';
import { type Db, deviceId, openStore } from './lib/store.js';
import { SyncEngine, type SyncStatus } from './lib/sync.js';
import { signOutOnTablet, type Unlocked } from './lib/vault.js';
import { CaseScreen } from './screens/CaseScreen.js';
import { Home } from './screens/Home.js';
import { LockScreen } from './screens/LockScreen.js';
import { SignIn } from './screens/SignIn.js';

const IDLE: SyncStatus = { state: 'idle', pending: 0, lastSentAt: null, message: null };

/**
 * The paramedic app: sign in or unlock (US-01), then record cases with or without a
 * signal (US-02). The outbox sends entries in the background while someone is signed in.
 */
export function App() {
  const [tablet, setTablet] = useState<{ db: Db; deviceId: string } | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [storage, setStorage] = useState<StorageHealth | null>(null);
  const [session, setSession] = useState<Unlocked | null>(null);
  const [locked, setLocked] = useState(false);
  const [renewing, setRenewing] = useState(false);
  const [sync, setSync] = useState<SyncStatus>(IDLE);
  const [version, setVersion] = useState(0);
  const [openCase, setOpenCase] = useState<string | null>(null);
  const online = useOnline();
  const sessionRef = useRef<Unlocked | null>(null);
  const engineRef = useRef<SyncEngine | null>(null);

  useEffect(() => {
    // Browsers allow encryption (Web Crypto) and offline storage only on HTTPS or localhost.
    if (!globalThis.isSecureContext || !globalThis.crypto?.subtle) {
      setFatal('Open the app over HTTPS (or on localhost). The browser allows encryption and offline use only there.');
      return;
    }
    openStore()
      .then(async (db) => setTablet({ db, deviceId: await deviceId(db) }))
      .catch(() => setFatal('This browser cannot store entries on the tablet. Use the tablet’s Chrome browser, not a private window.'));
    checkStorage()
      .then(setStorage)
      .catch(() => undefined);
  }, []);

  // While someone is signed in, their outbox is sent in the background.
  useEffect(() => {
    sessionRef.current = session;
    if (!tablet || !session) return;
    const engine = new SyncEngine({
      db: tablet.db,
      deviceId: tablet.deviceId,
      session: () => sessionRef.current,
      send: postEntries,
      onStatus: (status) => {
        setSync(status);
        setVersion((v) => v + 1);
      },
    });
    engineRef.current = engine;
    engine.start();
    return () => {
      engine.stop();
      engineRef.current = null;
    };
  }, [tablet, session]);

  const lock = useCallback(() => setLocked(true), []);
  useIdleLock(session !== null && !locked && !renewing, lock);

  if (fatal) {
    return (
      <main className="screen narrow">
        <p className="error">{fatal}</p>
      </main>
    );
  }
  if (!tablet) return <main className="screen narrow" />;

  if (!session || renewing) {
    return (
      <SignIn
        db={tablet.db}
        storage={storage}
        {...(renewing && session ? { renewFor: session.user.username, onCancel: () => setRenewing(false) } : {})}
        onUnlocked={(unlocked) => {
          setSession(unlocked);
          setRenewing(false);
          setLocked(false);
          setSync(IDLE);
          if (unlocked.user.user_id !== session?.user.user_id) setOpenCase(null);
        }}
      />
    );
  }

  if (locked) {
    return (
      <LockScreen
        db={tablet.db}
        session={session}
        pending={sync.pending}
        onUnlock={() => setLocked(false)}
        onSwitchUser={() => {
          // Leaves this person's sign-in saved, so they can unlock again later, even offline.
          setSession(null);
          setLocked(false);
          setOpenCase(null);
        }}
      />
    );
  }

  const state: AppState = {
    db: tablet.db,
    deviceId: tablet.deviceId,
    session,
    sync,
    storage,
    online,
    version,
    async record(entry) {
      const saved = await appendEntry(tablet.db, session, entry);
      setVersion((v) => v + 1);
      engineRef.current?.kick();
      return saved;
    },
    refresh: () => setVersion((v) => v + 1),
    renewSignIn: () => setRenewing(true),
    async signOut() {
      await signOutOnTablet(tablet.db, session.user.user_id);
      setSession(null);
      setOpenCase(null);
      setSync(IDLE);
    },
  };

  return (
    <AppContext.Provider value={state}>
      {openCase ? <CaseScreen incidentId={openCase} onBack={() => setOpenCase(null)} /> : <Home onOpenCase={setOpenCase} />}
    </AppContext.Provider>
  );
}
