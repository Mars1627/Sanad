import { RecentPositions } from './recent-positions.js';

describe('RecentPositions', () => {
  it('remembers a case position for 30 minutes', () => {
    let now = 0;
    const positions = new RecentPositions(30 * 60_000, 10, () => now);
    positions.remember('i-1', { lat: 1, lon: 2 });
    now = 30 * 60_000;
    expect(positions.get('i-1')).toEqual({ lat: 1, lon: 2 });
    now += 1;
    expect(positions.get('i-1')).toBeUndefined();
  });

  it('forgets the oldest case when full', () => {
    const positions = new RecentPositions(60_000, 2);
    positions.remember('a', { lat: 1, lon: 1 });
    positions.remember('b', { lat: 2, lon: 2 });
    positions.remember('c', { lat: 3, lon: 3 });
    expect(positions.get('a')).toBeUndefined();
    expect(positions.get('c')).toEqual({ lat: 3, lon: 3 });
  });
});
