import { open, seal } from './crypto.js';
import type { Db } from './store.js';
import type { Unlocked } from './vault.js';

/** What the crew chose online for a case: the hospital and the bed held there. Sealed like everything else. */
export interface CaseNote {
  hospital_id: string;
  hospital_name: string;
  reservation_id: string;
  expires_at: string;
  travel_time_s: number;
  estimated: boolean;
  /** Where the hospital is, for directions in Google Maps (notes saved before it have none). */
  hospital_location?: { lat: number; lon: number };
}

export async function saveNote(db: Db, session: Unlocked, incidentId: string, note: CaseNote): Promise<void> {
  await db.put('case_notes', { user_id: session.user.user_id, incident_id: incidentId, sealed: await seal(session.dataKey, note) });
}

export async function readNotes(db: Db, session: Unlocked): Promise<Map<string, CaseNote>> {
  const userId = session.user.user_id;
  const rows = await db.getAll('case_notes', IDBKeyRange.bound([userId, ''], [userId, '￿']));
  const notes = new Map<string, CaseNote>();
  for (const row of rows) notes.set(row.incident_id, await open<CaseNote>(session.dataKey, row.sealed));
  return notes;
}

export async function deleteNote(db: Db, userId: string, incidentId: string): Promise<void> {
  await db.delete('case_notes', [userId, incidentId]);
}
