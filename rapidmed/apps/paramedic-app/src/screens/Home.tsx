import { useState } from 'react';
import { useApp, useCases } from '../app-state.js';
import { Confirm } from '../components/Confirm.js';
import { SyncBadge } from '../components/SyncBadge.js';
import { clock, TRIAGE } from '../lib/format.js';

/** The crew member's cases on this tablet, and the button to start a new one. */
export function Home({ onOpenCase }: { onOpenCase: (incidentId: string) => void }) {
  const app = useApp();
  const { cases, notes, loaded } = useCases();
  const [askSignOut, setAskSignOut] = useState(false);
  const [starting, setStarting] = useState(false);

  async function startCase() {
    setStarting(true);
    try {
      // The tablet makes the case's ID, so a case can start with no signal.
      const incidentId = crypto.randomUUID();
      await app.record({ kind: 'incident_opened', incident_id: incidentId, payload: {} });
      onOpenCase(incidentId);
    } finally {
      setStarting(false);
    }
  }

  return (
    <main className="screen">
      <header className="bar">
        <div>
          <strong>{app.session.user.display_name}</strong>
          <span className="muted"> · Ambulance {app.session.user.ambulance_id}</span>
        </div>
        <button onClick={() => (app.sync.pending > 0 ? setAskSignOut(true) : void app.signOut())}>Sign out</button>
      </header>
      <SyncBadge />
      {app.storage?.warning && <p className="notice">{app.storage.warning}</p>}

      <button className="primary big wide" onClick={startCase} disabled={starting}>
        Start a new case
      </button>

      <h2 className="section-title">Cases on this tablet</h2>
      {loaded && cases.length === 0 && <p className="muted">No cases yet.</p>}
      {cases.map((view) => {
        const triage = TRIAGE.find((t) => t.level === view.triage_level);
        const latest = view.readings.find((r) => !r.corrected);
        const note = notes.get(view.incident_id);
        return (
          <button key={view.incident_id} className="card case-row" onClick={() => onOpenCase(view.incident_id)}>
            <span className="triage-dot" style={{ background: triage?.colour ?? '#9aa0a6' }}>
              {view.triage_level ?? '–'}
            </span>
            <span className="grow">
              <strong>Case opened {clock(view.opened_at)}</strong>
              <span className="muted">
                {' '}
                · {view.readings.filter((r) => !r.corrected).length} readings
                {latest?.values.heart_rate !== undefined ? ` · HR ${latest.values.heart_rate}` : ''}
                {note ? ` · ${note.hospital_name}` : ''}
                {view.handed_over_at ? ' · handed over' : ''}
              </span>
            </span>
            {view.waiting > 0 ? <span className="pill warn">{view.waiting} waiting</span> : <span className="pill ok">sent</span>}
          </button>
        );
      })}

      {askSignOut && (
        <Confirm
          title="Entries not sent yet"
          confirmLabel="Sign out anyway"
          cancelLabel="Stay signed in"
          onCancel={() => setAskSignOut(false)}
          onConfirm={() => void app.signOut()}
        >
          <p>
            {app.sync.pending} of your entries have not reached the hospital yet. They stay locked on this tablet and are sent the next time you sign
            in here with a signal.
          </p>
        </Confirm>
      )}
    </main>
  );
}
