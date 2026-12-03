import type { IncomingPatient, IncomingResponse } from '@rapidmed/contracts';
import type { IncomingReservation } from '../reservation/index.js';
import type { IncidentRow, VitalsRow } from './ingest.repository.js';

/** At most this many readings per patient on the hospital's list. */
export const READINGS_PER_PATIENT = 5;

/**
 * Builds a hospital's incoming list (US-07) from who is coming (Reservation) and
 * what the crews have sent (Vitals ingest). Pure, so it is easy to test.
 * A case with no entries yet still shows, with empty vital signs.
 */
export function buildIncomingList(
  hospitalId: string,
  coming: IncomingReservation[],
  incidents: IncidentRow[],
  vitals: VitalsRow[],
  now: Date,
): IncomingResponse {
  const incidentById = new Map(incidents.map((incident) => [incident.incident_id, incident]));
  const readingsById = new Map<string, VitalsRow[]>();
  for (const reading of vitals) {
    const list = readingsById.get(reading.incident_id) ?? [];
    list.push(reading);
    readingsById.set(reading.incident_id, list);
  }

  const patients: IncomingPatient[] = coming.map((reservation) => {
    const incident = incidentById.get(reservation.incident_id);
    const readings = (readingsById.get(reservation.incident_id) ?? [])
      .slice()
      .sort((a, b) => b.recorded_at.getTime() - a.recorded_at.getTime())
      .slice(0, READINGS_PER_PATIENT);
    return {
      incident_id: reservation.incident_id,
      ambulance_id: incident?.ambulance_id ?? null,
      reservation_id: reservation.reservation_id,
      reservation_status: reservation.status,
      bed_type: reservation.bed_type,
      eta: reservation.eta,
      eta_estimated: reservation.eta_estimated,
      triage_level: incident?.triage_level ?? null,
      opened_at: incident?.opened_at?.toISOString() ?? null,
      handed_over_at: incident?.handed_over_at?.toISOString() ?? null,
      vitals: readings.map((reading) => ({
        entry_id: reading.entry_id,
        recorded_at: reading.recorded_at.toISOString(),
        values: reading.values,
      })),
    };
  });

  patients.sort((a, b) => Date.parse(a.eta) - Date.parse(b.eta));
  return { hospital_id: hospitalId, generated_at: now.toISOString(), patients };
}
