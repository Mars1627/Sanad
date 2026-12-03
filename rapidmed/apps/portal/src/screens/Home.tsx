import type { LoginResponse } from '@rapidmed/contracts';
import { signOut } from '../api.js';

/** The portal's home. Each feature adds its own view here. */
export function Home({ session, onSignOut }: { session: LoginResponse; onSignOut: () => void }) {
  const { user } = session;
  return (
    <div className="layout">
      <header className="topbar">
        <strong className="brand-small">RapidMed Portal</strong>
        <span className="muted">
          {user.display_name}
          {user.hospital_id ? ` · ${user.hospital_id}` : ''}
        </span>
        <button onClick={() => void signOut().finally(onSignOut)}>Sign out</button>
      </header>
      <main className="content">
        <section className="panel">
          <h2>Incoming patients</h2>
          <p className="muted">Each ambulance on its way, with vital signs and arrival time. Arrives with Feature 3 (Omar).</p>
        </section>
        <section className="panel">
          <h2>Beds</h2>
          <p className="muted">Update free beds by type. Arrives with Feature 1 (Ziad).</p>
        </section>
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
