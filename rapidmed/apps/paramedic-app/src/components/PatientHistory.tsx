import type { PatientSummary } from '@rapidmed/contracts';
import { type FormEvent, useState } from 'react';
import { ApiError, breakGlassSummary, consentSummary } from '../api.js';
import { useApp } from '../app-state.js';

const QUICK_REASONS = [
  'Patient unconscious',
  'Altered mental status — unable to consent',
  'Severe trauma — immediate treatment required',
];

/**
 * Sanad patient history card (US-04, Feature 2 — owner: Marwan).
 * Lets the paramedic pull allergies, conditions, and medications via consent or break-glass.
 */
export function PatientHistory({ incidentId, patientRef }: { incidentId: string; patientRef: string | null }) {
  const app = useApp();
  const [summary, setSummary] = useState<PatientSummary | null>(null);
  const [accessUsed, setAccessUsed] = useState<'consent' | 'break_glass' | null>(null);
  const [showBreakGlass, setShowBreakGlass] = useState(false);
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function describeError(err: unknown): string {
    if (err instanceof ApiError) {
      if (err.status === 401) {
        app.renewSignIn();
        return 'Your sign-in has expired. Please sign in again.';
      }
      const retry = err.problem && typeof err.problem.retry_after_s === 'number' ? err.problem.retry_after_s : null;
      if (retry !== null) {
        return `${err.message} Try again in about ${retry}s.`;
      }
      return err.message;
    }
    return err instanceof Error ? err.message : 'Could not load patient history.';
  }

  async function openWithConsent() {
    if (!patientRef) return;
    setLoading(true);
    setError(null);
    try {
      const data = await consentSummary({ patient_ref: patientRef, incident_id: incidentId }, app.session.token);
      setSummary(data);
      setAccessUsed('consent');
      setShowBreakGlass(false);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoading(false);
    }
  }

  async function openBreakGlass(event: FormEvent) {
    event.preventDefault();
    if (!patientRef) return;
    if (!reason.trim()) {
      setError('Enter a reason before using break-glass access.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await breakGlassSummary(
        { patient_ref: patientRef, incident_id: incidentId, reason: reason.trim() },
        app.session.token,
      );
      setSummary(data);
      setAccessUsed('break_glass');
      setShowBreakGlass(false);
      setReason('');
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="card">
      <h2>Patient history (Sanad)</h2>

      {!patientRef && (
        <p className="muted">Save a Sanad patient ID above first (for example P-1029) to check allergies and medications.</p>
      )}

      {patientRef && (
        <div className="stack">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <button type="button" disabled={loading || !app.online} onClick={() => void openWithConsent()}>
              {loading && !showBreakGlass ? 'Loading…' : 'Patient consented'}
            </button>
            <button
              type="button"
              className="primary"
              disabled={loading || !app.online}
              onClick={() => {
                setShowBreakGlass((v) => !v);
                setError(null);
              }}
            >
              Break-glass (no consent)
            </button>
          </div>

          {!app.online && <p className="muted">Offline — Sanad history requires a signal.</p>}

          {showBreakGlass && (
            <form className="stack" onSubmit={(e) => void openBreakGlass(e)}>
              <p className="muted" style={{ margin: 0 }}>
                Break-glass access is logged permanently and flagged for supervisor review.
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {QUICK_REASONS.map((preset) => (
                  <button key={preset} type="button" onClick={() => setReason(preset)}>
                    {preset}
                  </button>
                ))}
              </div>
              <label>
                Reason for break-glass
                <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Why can the patient not consent?"
                  aria-label="Reason for break-glass"
                  maxLength={500}
                />
              </label>
              <div style={{ display: 'flex', gap: 10 }}>
                <button type="submit" className="primary" disabled={loading}>
                  {loading ? 'Opening…' : 'Confirm break-glass'}
                </button>
                <button type="button" disabled={loading} onClick={() => setShowBreakGlass(false)}>
                  Cancel
                </button>
              </div>
            </form>
          )}

          {error && (
            <p role="alert" style={{ color: '#8e1b1b', background: '#fdecea', padding: '10px 12px', borderRadius: 8, margin: 0 }}>
              {error}
            </p>
          )}

          {summary && summary.patient_ref === patientRef && (
            <div className="stack" style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }}>
              <div className="muted" style={{ fontSize: '0.9rem' }}>
                Source: {summary.source} · Access: {accessUsed === 'break_glass' ? 'Break-glass (audited & flagged)' : 'Consent (audited)'}
              </div>

              {summary.missing.length > 0 && (
                <p role="status" style={{ color: 'var(--warn)', background: '#fff8e1', padding: '8px 12px', borderRadius: 8, margin: 0 }}>
                  Partial record — Sanad could not return: {summary.missing.join(', ')}.
                </p>
              )}

              <div>
                <strong>Allergies: </strong>
                {summary.allergies.length > 0 ? (
                  <span style={{ color: 'var(--red)', fontWeight: 700 }}>{summary.allergies.join(', ')}</span>
                ) : (
                  <span className="muted">None recorded</span>
                )}
              </div>

              <div>
                <strong>Conditions: </strong>
                {summary.conditions.length > 0 ? summary.conditions.join(', ') : <span className="muted">None recorded</span>}
              </div>

              <div>
                <strong>Medications: </strong>
                {summary.medications.length > 0 ? summary.medications.join(', ') : <span className="muted">None recorded</span>}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
