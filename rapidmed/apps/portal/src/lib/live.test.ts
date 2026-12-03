import { shouldReload, shouldReloadBeds } from './live.js';

describe('shouldReload', () => {
  const onList = new Set(['incident-a']);

  it('reloads after (re)connecting', () => {
    expect(shouldReload('ready', { at: 'now' }, 'h-01', onList)).toBe(true);
  });

  it('reloads when a reservation at this hospital changes, not at another one', () => {
    expect(shouldReload('reservation.changed', { hospital_id: 'h-01', incident_id: 'x' }, 'h-01', onList)).toBe(true);
    expect(shouldReload('reservation.changed', { hospital_id: 'h-02', incident_id: 'x' }, 'h-01', onList)).toBe(false);
  });

  it('reloads when a patient on the list has new readings', () => {
    expect(shouldReload('incident.changed', { incident_id: 'incident-a' }, 'h-01', onList)).toBe(true);
    expect(shouldReload('incident.changed', { incident_id: 'incident-b' }, 'h-01', onList)).toBe(false);
  });

  it('ignores events for other screens', () => {
    expect(shouldReload('capacity.changed', { hospital_id: 'h-01' }, 'h-01', onList)).toBe(false);
  });
});

describe('shouldReloadBeds', () => {
  it('reloads after (re)connecting, and when the beds or holds of this hospital change', () => {
    expect(shouldReloadBeds('ready', {}, 'h-01')).toBe(true);
    expect(shouldReloadBeds('capacity.changed', { hospital_id: 'h-01' }, 'h-01')).toBe(true);
    expect(shouldReloadBeds('reservation.changed', { hospital_id: 'h-01', incident_id: 'x' }, 'h-01')).toBe(true);
  });

  it('ignores other hospitals and other events', () => {
    expect(shouldReloadBeds('capacity.changed', { hospital_id: 'h-02' }, 'h-01')).toBe(false);
    expect(shouldReloadBeds('incident.changed', { incident_id: 'x' }, 'h-01')).toBe(false);
  });
});
