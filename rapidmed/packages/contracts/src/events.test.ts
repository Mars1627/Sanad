import { describe, expect, it } from 'vitest';
import { parseEvent } from './events.js';

describe('parseEvent (zero-PHI rule for live events)', () => {
  it('accepts an event that carries IDs only', () => {
    const event = parseEvent({
      type: 'reservation.changed',
      subject_id: 'r-91c2',
      data: {
        reservation_id: 'r-91c2',
        hospital_id: 'h-01',
        incident_id: '6f1c1d3e-7a4b-4c3d-9e2f-1a2b3c4d5e6f',
        status: 'held',
      },
    });
    expect(event.type).toBe('reservation.changed');
  });

  it('refuses an event that carries anything else, such as vital signs', () => {
    expect(() =>
      parseEvent({
        type: 'incident.changed',
        subject_id: 'x',
        data: { incident_id: '6f1c1d3e-7a4b-4c3d-9e2f-1a2b3c4d5e6f', heart_rate: 140 },
      }),
    ).toThrow();
  });

  it('refuses an unknown event type', () => {
    expect(() => parseEvent({ type: 'patient.updated', subject_id: 'x', data: {} })).toThrow(/Unknown event type/);
  });
});
