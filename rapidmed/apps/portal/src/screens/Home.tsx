import type { HospitalSummary, LoginResponse } from '@rapidmed/contracts';
import { useEffect, useState } from 'react';
import { getHospitals, signOut } from '../api.js';
import { LiveEventsProvider } from '../hooks/live-context.js';
import { Beds } from './Beds.js';
import { Incoming } from './Incoming.js';

/** The portal's home: the incoming list, the beds, and the places other features fill in. */
export function Home({ session, onSignOut }: { session: LoginResponse; onSignOut: (reason?: string) => void }) {
  const { user } = session;
  const [hospitalId, setHospitalId] = useState<string | null>(user.hospital_id);
  const [hospitals, setHospitals] = useState<HospitalSummary[]>([]);

  // A supervisor can watch any hospital's incoming list; a coordinator sees their own.
  useEffect(() => {
    if (user.role !== 'supervisor') return;
    getHospitals(session.access_token)
      .then(({ hospitals: all }) => {
        setHospitals(all);
        setHospitalId((current) => current ?? all[0]?.hospital_id ?? null);
      })
      .catch(() => undefined);
  }, [user.role, session.access_token]);

  const expired = () => void signOut().finally(() => onSignOut('Your sign-in has expired. Please sign in again.'));

  return (
    <div className="layout">
      <header className="topbar">
        <strong className="brand-small">RapidMed Portal</strong>
        {user.role === 'supervisor' && hospitals.length > 0 && (
          <select value={hospitalId ?? ''} onChange={(e) => setHospitalId(e.target.value)} aria-label="Hospital">
            {hospitals.map((h) => (
              <option key={h.hospital_id} value={h.hospital_id}>
                {h.name}
              </option>
            ))}
          </select>
        )}
        <span className="muted">
          {user.display_name}
          {user.hospital_id ? ` · ${user.hospital_id}` : ''}
        </span>
        <button onClick={() => void signOut().finally(() => onSignOut())}>Sign out</button>
      </header>
      <main className="content">
        <LiveEventsProvider>
          {hospitalId && <Incoming session={session} hospitalId={hospitalId} onExpired={expired} />}
          {hospitalId && <Beds session={session} hospitalId={hospitalId} onExpired={expired} />}
        </LiveEventsProvider>
        {user.role === 'supervisor' && (
          <section className="panel">
            <h2>Break-glass review</h2>
            <p className="muted">Every emergency access to a patient's history. Arrives with Feature 2 (Marwan).</p>
          </section>
        )}
      </main>
    </div>
  );
}
