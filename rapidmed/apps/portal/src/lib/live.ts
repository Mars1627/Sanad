import type { EventType } from '@rapidmed/contracts';

/**
 * Live events carry IDs only (C8), so the portal never shows an event's content:
 * it decides whether the event concerns the list on screen and, if so, loads the
 * list again from the engine (SAD Section 4: no replay, re-read on each event).
 */
export function shouldReload(type: EventType | 'ready', data: unknown, hospitalId: string, incidentIds: ReadonlySet<string>): boolean {
  const ids = (data ?? {}) as { hospital_id?: string; incident_id?: string };
  switch (type) {
    case 'ready':
      return true; // (re)connected: anything may have changed while we were away
    case 'reservation.changed':
      return ids.hospital_id === hospitalId; // someone is now coming, or no longer
    case 'incident.changed':
      return ids.incident_id !== undefined && incidentIds.has(ids.incident_id); // new readings for a patient on the list
    default:
      return false; // beds, commands and ambulances have their own screens
  }
}
