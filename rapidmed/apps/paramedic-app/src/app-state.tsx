import type { OutboxEntry } from '@rapidmed/contracts';
import { createContext, useContext, useEffect, useState } from 'react';
import { buildCases, type CaseView, casesToPurge } from './lib/cases.js';
import { type CaseNote, deleteNote, readNotes } from './lib/notes.js';
import { deleteSentEntries, type NewEntry, readEntries, stream } from './lib/outbox.js';
import type { StorageHealth } from './lib/storage-check.js';
import type { Db } from './lib/store.js';
import type { SyncStatus } from './lib/sync.js';
import type { Unlocked } from './lib/vault.js';

/** What every screen of a signed-in crew member can use. */
export interface AppState {
  db: Db;
  deviceId: string;
  session: Unlocked;
  sync: SyncStatus;
  storage: StorageHealth | null;
  online: boolean;
  /** Changes whenever entries, acknowledgements or notes change, so screens reload. */
  version: number;
  /** Saves an entry on the tablet (resolves only once it is saved), then starts sending. */
  record(entry: NewEntry): Promise<OutboxEntry>;
  /** Something other than an entry changed (for example a case note). */
  refresh(): void;
  /** The sign-in has expired: ask for the password again, with a signal. */
  renewSignIn(): void;
  signOut(): Promise<void>;
}

export const AppContext = createContext<AppState | null>(null);

export function useApp(): AppState {
  const state = useContext(AppContext);
  if (!state) throw new Error('useApp needs a signed-in crew member');
  return state;
}

/** This crew member's cases, rebuilt from their sealed entries. Purges old cases (R-5). */
export function useCases(): { cases: CaseView[]; notes: Map<string, CaseNote>; loaded: boolean } {
  const { db, session, version } = useApp();
  const [state, setState] = useState<{ cases: CaseView[]; notes: Map<string, CaseNote>; loaded: boolean }>({
    cases: [],
    notes: new Map(),
    loaded: false,
  });

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const userId = session.user.user_id;
      const [entries, numbers, notes] = await Promise.all([readEntries(db, session), stream(db, userId), readNotes(db, session)]);
      let cases = buildCases(entries, numbers.ack_seq);
      const old = casesToPurge(cases, new Date());
      for (const view of old) {
        await deleteSentEntries(db, userId, view.entries);
        await deleteNote(db, userId, view.incident_id);
      }
      if (old.length) cases = cases.filter((view) => !old.includes(view));
      if (!cancelled) setState({ cases, notes, loaded: true });
    })();
    return () => {
      cancelled = true;
    };
  }, [db, session, version]);

  return state;
}
