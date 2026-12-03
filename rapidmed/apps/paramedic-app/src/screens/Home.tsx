import type { LoginResponse } from '@rapidmed/contracts';

/** The crew's home screen. Each feature adds its own screen here. */
export function Home({ session, onSignOut }: { session: LoginResponse; onSignOut: () => void }) {
  return (
    <main className="screen">
      <header className="bar">
        <div>
          <strong>{session.user.display_name}</strong>
          <span className="muted"> · Ambulance {session.user.ambulance_id}</span>
        </div>
        <button onClick={onSignOut}>Sign out</button>
      </header>
      <section className="card">
        <h2>Record vital signs</h2>
        <p className="muted">Works with or without a signal. Arrives with Feature 3 (Omar).</p>
      </section>
      <section className="card">
        <h2>Find a hospital and reserve a bed</h2>
        <p className="muted">Arrives with Feature 1 (Ziad).</p>
      </section>
      <section className="card">
        <h2>Patient history (break-glass)</h2>
        <p className="muted">Arrives with Feature 2 (Marwan).</p>
      </section>
    </main>
  );
}
