import type { HospitalWithBeds } from '../reservation/index.js';
import { NEAREST, nearestByStraightLine, rankHospitals } from './ranking-rules.js';

const hospital = (id: string, lat: number, lon: number, free = 1): HospitalWithBeds => ({
  hospital_id: id,
  name: `Hospital ${id}`,
  location: { lat, lon },
  free_beds: free,
  capacity_updated_at: null,
});

describe('nearestByStraightLine', () => {
  it('keeps the nearest 8, closest first', () => {
    const origin = { lat: 31.2, lon: 29.9 };
    const all = Array.from({ length: 12 }, (_, i) => hospital(`h-${i}`, 31.2 + (12 - i) * 0.01, 29.9));
    const nearest = nearestByStraightLine(origin, all);
    expect(nearest).toHaveLength(NEAREST);
    expect(nearest[0]!.hospital_id).toBe('h-11');
    expect(nearest.map((h) => h.hospital_id)).not.toContain('h-0');
  });
});

describe('rankHospitals', () => {
  it('puts the shortest travel time first', () => {
    const ranked = rankHospitals(
      [hospital('a', 0, 0), hospital('b', 0, 0), hospital('c', 0, 0)],
      [
        { hospital_id: 'a', travel_time_s: 900, estimated: false },
        { hospital_id: 'b', travel_time_s: 300, estimated: false },
        { hospital_id: 'c', travel_time_s: 600, estimated: true },
      ],
    );
    expect(ranked.map((h) => h.hospital_id)).toEqual(['b', 'c', 'a']);
    expect(ranked[1]!.estimated).toBe(true);
  });

  it('prefers more free beds between hospitals the same number of minutes away', () => {
    const ranked = rankHospitals(
      [hospital('few', 0, 0, 1), hospital('many', 0, 0, 6)],
      [
        { hospital_id: 'few', travel_time_s: 400, estimated: false },
        { hospital_id: 'many', travel_time_s: 410, estimated: false },
      ],
    );
    expect(ranked.map((h) => h.hospital_id)).toEqual(['many', 'few']);
  });

  it('still prefers a hospital a whole minute closer, even with fewer beds', () => {
    const ranked = rankHospitals(
      [hospital('near', 0, 0, 1), hospital('far', 0, 0, 9)],
      [
        { hospital_id: 'near', travel_time_s: 300, estimated: false },
        { hospital_id: 'far', travel_time_s: 400, estimated: false },
      ],
    );
    expect(ranked.map((h) => h.hospital_id)).toEqual(['near', 'far']);
  });

  it('leaves out a hospital with no travel time, and carries the capacity age through', () => {
    const withAge = { ...hospital('a', 0, 0), capacity_updated_at: '2026-12-08T10:00:00.000Z' };
    const ranked = rankHospitals([withAge, hospital('b', 0, 0)], [{ hospital_id: 'a', travel_time_s: 60, estimated: false }]);
    expect(ranked).toEqual([
      {
        hospital_id: 'a',
        name: 'Hospital a',
        free_beds: 1,
        travel_time_s: 60,
        estimated: false,
        capacity_updated_at: '2026-12-08T10:00:00.000Z',
        location: { lat: 0, lon: 0 },
      },
    ]);
  });
});
