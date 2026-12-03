import type { BedType, LatLon, RankedHospital } from '@rapidmed/contracts';
import { useState } from 'react';
import { ApiError, findDestinations, NetworkError, reserveBed } from '../api.js';
import { useApp } from '../app-state.js';
import { clock, minutes } from '../lib/format.js';
import { type CaseNote, saveNote } from '../lib/notes.js';

/** Used when the tablet cannot tell where it is (a demo point in Alexandria). */
const DEMO_LOCATION: LatLon = { lat: 31.2001, lon: 29.9187 };

/**
 * A simple stand-in for Feature 1 (Ziad: US-03, US-05) so a case can reach a hospital's
 * incoming list: ask for the top 3 hospitals, then hold a bed at one. Ziad's screen replaces it.
 * Needs a signal: holding a bed is the one step that cannot happen offline.
 */
export function HospitalPanel({ incidentId, note }: { incidentId: string; note: CaseNote | undefined }) {
  const app = useApp();
  const [bedType, setBedType] = useState<BedType>('general');
  const [options, setOptions] = useState<RankedHospital[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One key per attempt: a retry of the same hold never holds two beds (ADR-002).
  const [holdKey, setHoldKey] = useState(() => crypto.randomUUID());

  async function find() {
    setBusy(true);
    setError(null);
    try {
      const answer = await findDestinations({ incident_id: incidentId, location: await whereAmI(), bed_type: bedType }, app.session.token);
      setOptions(answer.hospitals);
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  }

  async function reserve(hospital: RankedHospital) {
    setBusy(true);
    setError(null);
    try {
      const held = await reserveBed({ incident_id: incidentId, hospital_id: hospital.hospital_id, bed_type: bedType }, app.session.token, holdKey);
      await saveNote(app.db, app.session, incidentId, {
        hospital_id: held.hospital_id,
        hospital_name: hospital.name,
        reservation_id: held.reservation_id,
        expires_at: held.expires_at,
        travel_time_s: hospital.travel_time_s,
        estimated: hospital.estimated,
      });
      setOptions(null);
      setHoldKey(crypto.randomUUID());
      app.refresh();
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  }

  if (note) {
    return (
      <section className="card">
        <h2>Hospital</h2>
        <p>
          <strong>Bed held at {note.hospital_name}</strong> until {clock(note.expires_at)}. About {minutes(note.travel_time_s)} away
          {note.estimated ? ' (estimate)' : ''}.
        </p>
        <p className="muted">The hospital sees this patient and every reading you save.</p>
      </section>
    );
  }

  return (
    <section className="card">
      <h2>Hospital</h2>
      <p className="muted">Stand-in until Feature 1 (Ziad). Needs a signal.</p>
      <div className="row">
        <select value={bedType} onChange={(e) => setBedType(e.target.value as BedType)} aria-label="Bed type">
          <option value="general">General bed</option>
          <option value="icu">ICU bed</option>
          <option value="resuscitation">Resuscitation bay</option>
        </select>
        <button className="big" onClick={find} disabled={busy || !app.online}>
          {busy && !options ? 'Searching…' : 'Find hospitals'}
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {options && options.length === 0 && <p>No hospital has a free bed of this type.</p>}
      {options?.map((hospital) => (
        <div key={hospital.hospital_id} className="option">
          <div>
            <strong>{hospital.name}</strong>
            <div className="muted">
              {minutes(hospital.travel_time_s)}
              {hospital.estimated ? ' (estimate)' : ''} · {hospital.free_beds} free
            </div>
          </div>
          <button className="primary" disabled={busy} onClick={() => reserve(hospital)}>
            Hold a bed
          </button>
        </div>
      ))}
    </section>
  );
}

function whereAmI(): Promise<LatLon> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(DEMO_LOCATION);
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({ lat: position.coords.latitude, lon: position.coords.longitude }),
      () => resolve(DEMO_LOCATION),
      { timeout: 5000, maximumAge: 60_000 },
    );
  });
}

function explain(error: unknown): string {
  if (error instanceof NetworkError) return 'No signal. Try again when the signal is back.';
  if (error instanceof ApiError) return error.message;
  return 'Something went wrong. Try again.';
}
