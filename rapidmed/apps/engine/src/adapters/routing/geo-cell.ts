import type { LatLon } from '@rapidmed/contracts';

const KM_PER_DEGREE_LAT = 111.32;

export interface OriginCell {
  /** The same for every position in the cell, for example "3475:3353". */
  key: string;
  /** The middle of the cell: the only origin the maps provider ever sees. */
  center: LatLon;
}

/**
 * Rounds a position to its square cell, about 1 km across (ADR-004 (b)).
 * The cell is the cache key, and its middle is the origin sent to the maps
 * provider, so the ambulance's exact position never leaves RapidMed. Any point
 * of a 1 km cell is at most about 0.7 km from its middle.
 */
export function toCell(position: LatLon, sizeKm = 1): OriginCell {
  const latStep = sizeKm / KM_PER_DEGREE_LAT;
  const row = Math.floor(position.lat / latStep);
  const centerLat = (row + 0.5) * latStep;
  // A degree of longitude gets shorter away from the equator.
  const lonStep = latStep / Math.max(0.01, Math.cos((centerLat * Math.PI) / 180));
  const col = Math.floor(position.lon / lonStep);
  return { key: `${row}:${col}`, center: { lat: round6(centerLat), lon: round6((col + 0.5) * lonStep) } };
}

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}
