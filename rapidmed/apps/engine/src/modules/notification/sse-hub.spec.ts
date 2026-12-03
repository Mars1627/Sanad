import type { MessageEvent } from '@nestjs/common';
import type { LiveEvent } from '@rapidmed/contracts';
import type { AuthUser } from '../access/index.js';
import { shouldReceive, SseHub } from './sse-hub.js';

const coordinator = (hospitalId: string): AuthUser => ({
  user_id: `u-${hospitalId}`,
  username: 'c',
  display_name: 'C',
  role: 'coordinator',
  hospital_id: hospitalId,
  ambulance_id: null,
});
const supervisor: AuthUser = { ...coordinator('x'), role: 'supervisor', hospital_id: null };

const heldAtH01: LiveEvent = {
  event_id: '7',
  type: 'reservation.changed',
  subject_id: 'r-1',
  data: { reservation_id: 'r-1', hospital_id: 'h-01', incident_id: '6f1c1d3e-7a4b-4c3d-9e2f-1a2b3c4d5e6f', status: 'held' },
};

describe('SseHub', () => {
  it('sends a hospital event to that hospital and to supervisors only', () => {
    expect(shouldReceive(coordinator('h-01'), heldAtH01)).toBe(true);
    expect(shouldReceive(coordinator('h-02'), heldAtH01)).toBe(false);
    expect(shouldReceive(supervisor, heldAtH01)).toBe(true);
  });

  it('starts each stream with `ready` and stops sending after the stream closes', () => {
    const hub = new SseHub();
    const received: MessageEvent[] = [];
    const subscription = hub.subscribe(coordinator('h-01')).subscribe((event) => received.push(event));

    expect(received.map((e) => e.type)).toEqual(['ready']);
    expect(hub.publish(heldAtH01)).toBe(1);
    expect(received.at(-1)).toMatchObject({ id: '7', type: 'reservation.changed', data: heldAtH01.data });

    subscription.unsubscribe();
    expect(hub.openStreams).toBe(0);
    expect(hub.publish(heldAtH01)).toBe(0);
  });
});
