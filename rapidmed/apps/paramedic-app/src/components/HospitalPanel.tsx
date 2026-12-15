import type { BedType, LatLon, RankedHospital } from '@rapidmed/contracts';
import { useState } from 'react';
import { ApiError, findDestinations, NetworkError, noBedProblem, releaseBed, reserveBed } from '../api.js';
import { useApp } from '../app-state.js';
import { clock, minutes } from '../lib/format.js';
import { accuracyText, DEMO_POINTS, type DemoPoint, whereAmI } from '../lib/location.js';
import { type CaseNote, deleteNote, saveNote } from '../lib/notes.js';
import { Confirm } from './Confirm.js';

const BED_NAMES: Record<BedType, string> = { general: 'General bed', icu: 'ICU bed', resuscitation: 'Resuscitation bay' };

/**
 * Choose a hospital and hold a bed there (Feature 1: US-03, US-05). The engine
 * ranks the three best hospitals with a free bed of the type needed, from where the
 * device is; times are marked "estimated" when the maps service gave no live time
 * (QAS-2). The panel always says where the ranking was made from, and when the device
 * has no position it says why and lets the crew choose a demo point instead of
 * putting one in silently. Holding is the one step that needs a signal (ADR-002). If
 * another crew took the last bed, the answer names the next-best hospital, and one
 * tap holds a bed there (QAS-4).
 */
export function HospitalPanel({ incidentId, note }: { incidentId: string; note: CaseNote | undefined }) {
  const app = useApp();
  const [bedType, setBedType] = useState<BedType>('general');
  const [options, setOptions] = useState<RankedHospital[] | null>(null);
  const [estimated, setEstimated] = useState(false);
  const [position, setPosition] = useState<LatLon | null>(null);
  // Where the shown ranking was made from, and why there is no position when there is none.
  const [origin, setOrigin] = useState<{ text: string; demo: boolean } | null>(null);
  const [noPosition, setNoPosition] = useState<string | null>(null);
  const [nextBest, setNextBest] = useState<{ full: string; hospital: RankedHospital | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmRelease, setConfirmRelease] = useState(false);
  // One key per attempt: a retry of the same hold never holds two beds (ADR-002).
  const [holdKey, setHoldKey] = useState(() => crypto.randomUUID());

  async function find() {
    setBusy(true);
    setError(null);
    setNextBest(null);
    setNoPosition(null);
    try {
      const where = await whereAmI();
      if (!where.found) {
        setOptions(null);
        setNoPosition(where.reason);
        return;
      }
      await rankFrom(where.location, { text: `your location (${accuracyText(where.accuracy_m)})`, demo: false });
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  }

  /** Only when the crew chooses it: rank from a demo point, and say so with the list. */
  async function findFromDemoPoint(point: DemoPoint) {
    setBusy(true);
    setError(null);
    setNoPosition(null);
    try {
      await rankFrom(point.location, { text: `the demo point at ${point.name}, not from your location`, demo: true });
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  }

  async function rankFrom(location: LatLon, from: { text: string; demo: boolean }) {
    const answer = await findDestinations({ incident_id: incidentId, location, bed_type: bedType }, app.session.token);
    setPosition(location);
    setOrigin(from);
    setOptions(answer.hospitals);
    setEstimated(answer.estimated);
  }

  async function reserve(hospital: RankedHospital) {
    setBusy(true);
    setError(null);
    try {
      const held = await reserveBed(
        { incident_id: incidentId, hospital_id: hospital.hospital_id, bed_type: bedType, ...(position ? { location: position } : {}) },
        app.session.token,
        holdKey,
      );
      await saveNote(app.db, app.session, incidentId, {
        hospital_id: held.hospital_id,
        hospital_name: hospital.name,
        reservation_id: held.reservation_id,
        expires_at: held.expires_at,
        travel_time_s: hospital.travel_time_s,
        estimated: hospital.estimated,
        ...(hospital.location ? { hospital_location: hospital.location } : {}),
      });
      setOptions(null);
      setNextBest(null);
      setHoldKey(crypto.randomUUID());
      app.refresh();
    } catch (e) {
      const noBed = noBedProblem(e);
      if (noBed) {
        // The key now stands for "no bed here", so the next attempt needs a new one.
        setHoldKey(crypto.randomUUID());
        setOptions(null);
        setNextBest({ full: hospital.name, hospital: noBed.next_best_hospital });
      } else {
        setError(explain(e));
      }
    } finally {
      setBusy(false);
    }
  }

  async function giveBack() {
    if (!note) return;
    setConfirmRelease(false);
    setBusy(true);
    setError(null);
    try {
      await releaseBed(note.reservation_id, app.session.token);
      await deleteNote(app.db, app.session.user.user_id, incidentId);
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
        {note.hospital_location && (
          <p>
            <a href={directionsUrl(note.hospital_location)} target="_blank" rel="noreferrer">
              Directions in Google Maps
            </a>
          </p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button onClick={() => setConfirmRelease(true)} disabled={busy || !app.online}>
          Give the bed back
        </button>
        {confirmRelease && (
          <Confirm title="Give the bed back?" confirmLabel="Give it back" onConfirm={() => void giveBack()} onCancel={() => setConfirmRelease(false)}>
            <p>
              {note.hospital_name} will stop expecting this patient, and another crew can take the bed. You can choose a hospital
              again afterwards.
            </p>
          </Confirm>
        )}
      </section>
    );
  }

  return (
    <section className="card">
      <h2>Hospital</h2>
      <p className="muted">Needs a signal. Without one, call the hospital on the radio.</p>
      <div className="row">
        <select value={bedType} onChange={(e) => setBedType(e.target.value as BedType)} aria-label="Bed type" disabled={busy}>
          {(Object.keys(BED_NAMES) as BedType[]).map((type) => (
            <option key={type} value={type}>
              {BED_NAMES[type]}
            </option>
          ))}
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
      {nextBest && (
        <div className="notice" role="alert">
          <p>
            <strong>{nextBest.full} has no {BED_NAMES[bedType].toLowerCase()} left.</strong> Another crew took the last one.
          </p>
          {nextBest.hospital ? (
            <HospitalOption hospital={nextBest.hospital} busy={busy} label="Hold a bed here" onHold={reserve} />
          ) : (
            <p>No other hospital has one free. Call dispatch on the radio.</p>
          )}
        </div>
      )}
      {noPosition && (
        <div className="notice" role="alert">
          <p>
            <strong>Your location is not available:</strong> {noPosition}.
          </p>
          <p>Press Find hospitals again once that is fixed, or rank from a demo point:</p>
          <div className="row">
            {DEMO_POINTS.map((point) => (
              <button key={point.id} onClick={() => void findFromDemoPoint(point)} disabled={busy || !app.online}>
                From {point.name}
              </button>
            ))}
          </div>
        </div>
      )}
      {options && origin && <p className={origin.demo ? 'notice' : 'muted'}>Ranked from {origin.text}.</p>}
      {options && estimated && (
        <p className="notice">
          Times marked "estimate" are not live: the maps service was slow or unavailable, or its quota is used up, so they come
          from an earlier answer or the straight-line distance.
        </p>
      )}
      {options && options.length === 0 && <p>No hospital has a free {BED_NAMES[bedType].toLowerCase()}.</p>}
      {options?.map((hospital) => (
        <HospitalOption key={hospital.hospital_id} hospital={hospital} busy={busy} label="Hold a bed" onHold={reserve} />
      ))}
    </section>
  );
}

function HospitalOption(props: { hospital: RankedHospital; busy: boolean; label: string; onHold: (hospital: RankedHospital) => void }) {
  const { hospital } = props;
  return (
    <div className="option">
      <div>
        <strong>{hospital.name}</strong>
        <div className="muted">
          {minutes(hospital.travel_time_s)}
          {hospital.estimated ? ' (estimate)' : ''} · {hospital.free_beds} free
          {hospital.capacity_updated_at ? ` · beds updated ${clock(hospital.capacity_updated_at)}` : ''}
        </div>
      </div>
      <button className="primary" disabled={props.busy} onClick={() => props.onHold(hospital)}>
        {props.label}
      </button>
    </div>
  );
}

/** Google Maps driving directions from where the tablet is to the hospital (opens the Maps app on a phone). */
export function directionsUrl(to: LatLon): string {
  const destination = `${to.lat},${to.lon}`;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}&travelmode=driving`;
}

function explain(error: unknown): string {
  if (error instanceof NetworkError) return 'No signal. Try again when the signal is back.';
  if (error instanceof ApiError) return error.message;
  return 'Something went wrong. Try again.';
}
