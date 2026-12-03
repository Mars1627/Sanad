import type { LatLon } from '@rapidmed/contracts';

const EARTH_RADIUS_M = 6_371_000;

/** Great-circle (straight-line) distance between two points, in metres. */
export function distanceMetres(from: LatLon, to: LatLon): number {
  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRad(to.lat - from.lat);
  const dLon = toRad(to.lon - from.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(from.lat)) * Math.cos(toRad(to.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}
