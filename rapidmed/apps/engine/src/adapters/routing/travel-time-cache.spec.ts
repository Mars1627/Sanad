import { TravelTimeCache } from './travel-time-cache.js';

describe('TravelTimeCache (5 min fresh, 30 min for the fallback)', () => {
  const MIN = 60_000;

  it('is fresh for 5 minutes, then usable only as a fallback until 30 minutes', () => {
    let now = 0;
    const cache = new TravelTimeCache(5 * MIN, 30 * MIN, () => now);
    cache.put('cell', 'h-01', 420);
    now = 5 * MIN;
    expect(cache.fresh('cell', 'h-01')).toBe(420);
    now = 5 * MIN + 1;
    expect(cache.fresh('cell', 'h-01')).toBeNull();
    expect(cache.usable('cell', 'h-01')).toBe(420);
    now = 30 * MIN + 1;
    expect(cache.usable('cell', 'h-01')).toBeNull();
    expect(cache.size).toBe(0);
  });

  it('keeps cells and hospitals apart', () => {
    const cache = new TravelTimeCache(MIN, MIN);
    cache.put('a', 'h-01', 100);
    expect(cache.fresh('b', 'h-01')).toBeNull();
    expect(cache.fresh('a', 'h-02')).toBeNull();
  });

  it('drops the oldest entry when full', () => {
    const cache = new TravelTimeCache(MIN, MIN, Date.now, 2);
    cache.put('a', 'h-01', 1);
    cache.put('a', 'h-02', 2);
    cache.put('a', 'h-01', 3); // refreshed, so h-02 is now the oldest
    cache.put('a', 'h-03', 4);
    expect(cache.usable('a', 'h-02')).toBeNull();
    expect(cache.usable('a', 'h-01')).toBe(3);
    expect(cache.usable('a', 'h-03')).toBe(4);
  });
});
