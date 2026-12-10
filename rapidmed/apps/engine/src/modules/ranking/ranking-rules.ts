import type { LatLon, RankedHospital } from '@rapidmed/contracts';
import { distanceMetres } from '../../platform/geo.js';
import type { TravelTime } from '../../adapters/routing/index.js';
import type { HospitalWithBeds } from '../reservation/index.js';

/** Only the nearest 8 by straight line go to the maps provider: at most 8 elements a call (ADR-004 (a)). */
export const NEAREST = 8;

/** The crew sees the top three (US-03). */
export const TOP = 3;

/** The `count` hospitals closest to `origin` in a straight line, closest first. */
export function nearestByStraightLine<T extends { hospital_id: string; location: LatLon }>(origin: LatLon, hospitals: T[], count = NEAREST): T[] {
  return hospitals
    .map((hospital) => ({ hospital, metres: distanceMetres(origin, hospital.location) }))
    .sort((a, b) => a.metres - b.metres || a.hospital.hospital_id.localeCompare(b.hospital.hospital_id))
    .slice(0, count)
    .map(({ hospital }) => hospital);
}

/**
 * The ranking rule (US-03): the shortest travel time first, counted in whole
 * minutes; between hospitals the same number of minutes away, the one with more
 * free beds first (it is less likely to be full when the crew asks); then the
 * exact time, then the ID, so the order never depends on chance.
 */
export function rankHospitals(candidates: HospitalWithBeds[], times: TravelTime[]): RankedHospital[] {
  const timeOf = new Map(times.map((time) => [time.hospital_id, time]));
  return candidates
    .flatMap((candidate) => {
      const time = timeOf.get(candidate.hospital_id);
      if (!time) return [];
      return [
        {
          hospital_id: candidate.hospital_id,
          name: candidate.name,
          free_beds: candidate.free_beds,
          travel_time_s: time.travel_time_s,
          estimated: time.estimated,
          capacity_updated_at: candidate.capacity_updated_at,
          location: candidate.location,
        },
      ];
    })
    .sort(
      (a, b) =>
        wholeMinutes(a.travel_time_s) - wholeMinutes(b.travel_time_s) ||
        b.free_beds - a.free_beds ||
        a.travel_time_s - b.travel_time_s ||
        a.hospital_id.localeCompare(b.hospital_id),
    );
}

function wholeMinutes(seconds: number): number {
  return Math.round(seconds / 60);
}
