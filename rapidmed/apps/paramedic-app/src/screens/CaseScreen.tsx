import type { VitalSigns } from '@rapidmed/contracts';
import { type FormEvent, useState } from 'react';
import { useApp, useCases } from '../app-state.js';
import { Confirm } from '../components/Confirm.js';
import { HospitalPanel } from '../components/HospitalPanel.js';
import { PatientHistory } from '../components/PatientHistory.js';
import { SyncBadge } from '../components/SyncBadge.js';
import { TriagePicker } from '../components/TriagePicker.js';
import { VitalsForm } from '../components/VitalsForm.js';
import type { Reading } from '../lib/cases.js';
import { clock, VITAL_LABELS } from '../lib/format.js';

/** One case: vital signs, triage, patient ID, hospital and handover (US-02). Works with no signal. */
export function CaseScreen({ incidentId, onBack }: { incidentId: string; onBack: () => void }) {
  const app = useApp();
  const { cases, notes, loaded } = useCases();
  const [correcting, setCorrecting] = useState<Reading | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [askHandover, setAskHandover] = useState(false);
  const [patientRef, setPatientRef] = useState('');
  const view = cases.find((c) => c.incident_id === incidentId);
  const note = notes.get(incidentId);

  if (!loaded) return <main className="screen" />;
  if (!view) {
    return (
      <main className="screen">
        <button onClick={onBack}>← Cases</button>
        <p>This case is no longer on the tablet.</p>
      </main>
    );
  }

  async function saveReading(values: VitalSigns) {
    const saved = await app.record({
      kind: 'vitals',
      incident_id: incidentId,
      payload: correcting ? { values, supersedes: correcting.entry_id } : { values },
    });
    setCorrecting(null);
    setSavedAt(saved.recorded_at);
  }

  async function savePatient(event: FormEvent) {
    event.preventDefault();
    if (!patientRef.trim()) return;
    await app.record({ kind: 'patient_identified', incident_id: incidentId, payload: { patient_ref: patientRef.trim() } });
    setPatientRef('');
  }

  const handedOver = view.handed_over_at !== null;
  const readings = view.readings;

  return (
    <main className="screen" data-incident={incidentId}>
      <header className="bar">
        <button onClick={onBack}>← Cases</button>
        <div className="muted">
          Case opened {clock(view.opened_at)}
          {handedOver ? ` · handed over ${clock(view.handed_over_at!)}` : ''}
        </div>
      </header>
      <SyncBadge />
      {savedAt && (
        <p className="saved" role="status">
          ✓ Reading of {clock(savedAt)} saved on this tablet{app.sync.pending > 0 ? '. It goes to the hospital when there is a signal.' : '.'}
        </p>
      )}

      {!handedOver && (
        <>
          <TriagePicker level={view.triage_level} onPick={(level) => void app.record({ kind: 'triage', incident_id: incidentId, payload: { level } })} />
          <VitalsForm
            key={correcting?.entry_id ?? 'new'}
            title={correcting ? `Correct the ${clock(correcting.recorded_at)} reading` : 'New reading'}
            initial={correcting?.values}
            onSave={saveReading}
            {...(correcting ? { onCancel: () => setCorrecting(null) } : {})}
          />
        </>
      )}

      <section className="card">
        <h2>Readings</h2>
        {readings.length === 0 && <p className="muted">No readings yet.</p>}
        {readings.length > 0 && (
          <div className="table-wrap">
            <table className="readings">
              <thead>
                <tr>
                  <th>Time</th>
                  {Object.values(VITAL_LABELS).map((v) => (
                    <th key={v.label}>
                      {v.label}
                      <span className="unit"> {v.unit}</span>
                    </th>
                  ))}
                  <th />
                </tr>
              </thead>
              <tbody>
                {readings.map((r) => (
                  <tr key={r.entry_id} className={r.corrected ? 'corrected' : ''}>
                    <td>
                      {clock(r.recorded_at)}
                      <div className={r.sent ? 'tiny ok' : 'tiny warn'}>{r.sent ? '✓ sent' : 'waiting'}</div>
                    </td>
                    <td>{r.values.heart_rate ?? '–'}</td>
                    <td>{r.values.systolic_bp ?? '–'}</td>
                    <td>{r.values.diastolic_bp ?? '–'}</td>
                    <td>{r.values.resp_rate ?? '–'}</td>
                    <td>{r.values.spo2 ?? '–'}</td>
                    <td>
                      {r.corrected ? (
                        <span className="tiny">corrected</span>
                      ) : (
                        !handedOver && (
                          <button className="small" onClick={() => setCorrecting(r)}>
                            Correct
                          </button>
                        )
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <h2>Patient</h2>
        {view.patient_ref ? <p>Sanad patient ID: {view.patient_ref}</p> : <p className="muted">Not identified yet.</p>}
        {!handedOver && (
          <form className="row" onSubmit={savePatient}>
            <input className="grow" value={patientRef} onChange={(e) => setPatientRef(e.target.value)} placeholder="Sanad patient ID" aria-label="Sanad patient ID" />
            <button>Save</button>
          </form>
        )}
      </section>

      <PatientHistory incidentId={incidentId} patientRef={view.patient_ref} />

      <HospitalPanel incidentId={incidentId} note={note} />

      {!handedOver && (
        <button className="big wide" onClick={() => setAskHandover(true)}>
          Patient handed over
        </button>
      )}
      {askHandover && (
        <Confirm
          title="Hand over this patient?"
          confirmLabel="Handed over"
          onCancel={() => setAskHandover(false)}
          onConfirm={() => {
            setAskHandover(false);
            void app.record({ kind: 'handover', incident_id: incidentId, payload: note ? { hospital_id: note.hospital_id } : {} });
          }}
        >
          <p>The case closes on this tablet. It is deleted from the tablet 24 hours after handover, once everything is sent.</p>
        </Confirm>
      )}
    </main>
  );
}
