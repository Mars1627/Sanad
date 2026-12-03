import { implausibleFields, type IncomingPatient, VITAL_SIGN_FIELDS, type VitalSigns } from '@rapidmed/contracts';
import { BED_NAMES, clock, relative, TRIAGE, VITAL_LABELS } from '../lib/format.js';

/** One incoming patient: who is coming, how urgent, when, and the latest vital signs (US-07). */
export function PatientCard({ patient, now }: { patient: IncomingPatient; now: number }) {
  const triage = patient.triage_level ? TRIAGE[patient.triage_level] : undefined;
  const latest = patient.vitals[0];
  const arrived = patient.handed_over_at !== null;

  return (
    <article className="patient" data-incident={patient.incident_id} style={{ borderLeftColor: triage?.colour ?? '#9aa0a6' }}>
      <header className="patient-head">
        <span className="triage" style={{ background: triage?.colour ?? '#9aa0a6' }}>
          {patient.triage_level ?? '?'}
        </span>
        <div className="grow">
          <strong>{triage ? `Triage ${patient.triage_level} · ${triage.name}` : 'Not triaged yet'}</strong>
          <div className="muted">
            {patient.ambulance_id ? `Ambulance ${patient.ambulance_id}` : 'Ambulance not reported yet'} · {BED_NAMES[patient.bed_type]} ·{' '}
            reservation {patient.reservation_status}
          </div>
        </div>
        <div className="eta">
          {arrived ? (
            <strong>Handed over {clock(patient.handed_over_at!)}</strong>
          ) : (
            <>
              <strong>Arrives {relative(patient.eta, now)}</strong>
              <div className="muted">
                {clock(patient.eta)}
                {patient.eta_estimated ? ' · estimate' : ''}
              </div>
            </>
          )}
        </div>
      </header>

      {latest ? (
        <>
          <div className="latest">
            {VITAL_SIGN_FIELDS.map((field) => {
              const value = latest.values[field];
              const odd = value !== undefined && implausibleFields({ [field]: value } as VitalSigns).length > 0;
              return (
                <div key={field} className={odd ? 'vital odd' : 'vital'}>
                  <span className="muted">{VITAL_LABELS[field].short}</span>
                  <strong>{value ?? '–'}</strong>
                  <span className="unit">{VITAL_LABELS[field].unit}</span>
                </div>
              );
            })}
            <div className="vital when">
              <span className="muted">Taken</span>
              <strong>{clock(latest.recorded_at)}</strong>
              <span className="unit">{relative(latest.recorded_at, now)}</span>
            </div>
          </div>
          {patient.vitals.length > 1 && (
            <table className="history">
              <thead>
                <tr>
                  <th>Time</th>
                  {VITAL_SIGN_FIELDS.map((field) => (
                    <th key={field}>{VITAL_LABELS[field].short}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {patient.vitals.map((reading) => (
                  <tr key={reading.entry_id}>
                    <td>{clock(reading.recorded_at)}</td>
                    {VITAL_SIGN_FIELDS.map((field) => (
                      <td key={field}>{reading.values[field] ?? '–'}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      ) : (
        <p className="muted">No vital signs yet. They appear as soon as the crew's tablet has a signal.</p>
      )}
    </article>
  );
}
