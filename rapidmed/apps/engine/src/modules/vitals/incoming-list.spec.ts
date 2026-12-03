import { IncomingResponse } from '@rapidmed/contracts';
import type { IncomingReservation } from '../reservation/index.js';
import { buildIncomingList } from './incoming-list.js';
import type { IncidentRow, VitalsRow } from './ingest.repository.js';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

const reservation = (incident_id: string, eta: string): IncomingReservation => ({
  reservation_id: `r-${incident_id.slice(0, 4)}`,
  incident_id,
  hospital_id: 'h-01',
  bed_type: 'resuscitation',
  status: 'held',
  eta,
  eta_estimated: false,
});

const reading = (incident_id: string, n: number, minute: number): VitalsRow => ({
  incident_id,
  entry_id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  recorded_at: new Date(`2026-12-08T10:${String(minute).padStart(2, '0')}:00.000Z`),
  values: { heart_rate: 100 + n },
});

describe('buildIncomingList', () => {
  const now = new Date('2026-12-08T10:30:00.000Z');

  it('lists the soonest arrival first, with triage level and newest readings first', () => {
    const incidents: IncidentRow[] = [
      { incident_id: A, ambulance_id: 'amb-01', triage_level: 2, opened_at: new Date('2026-12-08T10:00:00.000Z'), handed_over_at: null },
    ];
    const vitals = [reading(A, 1, 5), reading(A, 2, 15), reading(A, 3, 10)];
    const list = buildIncomingList('h-01', [reservation(B, '2026-12-08T10:50:00.000Z'), reservation(A, '2026-12-08T10:40:00.000Z')], incidents, vitals, now);

    expect(IncomingResponse.parse(list)).toEqual(list);
    expect(list.patients.map((p) => p.incident_id)).toEqual([A, B]);
    const first = list.patients[0]!;
    expect(first.ambulance_id).toBe('amb-01');
    expect(first.triage_level).toBe(2);
    expect(first.opened_at).toBe('2026-12-08T10:00:00.000Z');
    expect(first.vitals.map((v) => v.values.heart_rate)).toEqual([102, 103, 101]);
  });

  it('still shows a patient whose crew has sent nothing yet', () => {
    const list = buildIncomingList('h-01', [reservation(B, '2026-12-08T10:50:00.000Z')], [], [], now);
    expect(list.patients[0]).toMatchObject({ incident_id: B, ambulance_id: null, triage_level: null, opened_at: null, vitals: [] });
  });

  it('keeps at most five readings per patient', () => {
    const vitals = Array.from({ length: 8 }, (_, i) => reading(A, i + 1, i));
    const list = buildIncomingList('h-01', [reservation(A, '2026-12-08T10:40:00.000Z')], [], vitals, now);
    expect(list.patients[0]!.vitals.map((v) => v.values.heart_rate)).toEqual([108, 107, 106, 105, 104]);
  });
});
