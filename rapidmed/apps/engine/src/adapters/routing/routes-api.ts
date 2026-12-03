import type { LatLon } from '@rapidmed/contracts';

/**
 * The Google Routes API's route matrix (SAD Table 12, I5), which the fake maps
 * service answers in the same shape:
 *   POST {base}/distanceMatrix/v2:computeRouteMatrix
 * One origin and up to 8 destinations a call, so at most 8 billed elements.
 */
export const ROUTE_MATRIX_PATH = '/distanceMatrix/v2:computeRouteMatrix';

/** Google requires a field mask. Keep "status" in it, or failed elements look fine. */
export const FIELD_MASK = 'originIndex,destinationIndex,status,condition,distanceMeters,duration';

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export function routeMatrixBody(origin: LatLon, destinations: LatLon[]): unknown {
  const waypoint = (point: LatLon) => ({ waypoint: { location: { latLng: { latitude: point.lat, longitude: point.lon } } } });
  return {
    origins: [waypoint(origin)],
    destinations: destinations.map(waypoint),
    travelMode: 'DRIVE',
    routingPreference: 'TRAFFIC_AWARE',
  };
}

/** "343s" or "3.5s" (protobuf Duration) to whole seconds. */
export function parseDuration(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d+(?:\.\d+)?)s$/.exec(value);
  return match ? Math.round(Number(match[1])) : null;
}

/**
 * Reads the answer: one element per destination, in any order. A missing index
 * means 0 (proto3 JSON leaves zero values out). An element with an error status
 * or no route gives null for that destination, which then gets an estimate.
 */
export function parseRouteMatrix(body: unknown, destinationCount: number): Array<number | null> {
  if (!Array.isArray(body)) throw new Error('The route matrix answer is not a list');
  const seconds: Array<number | null> = Array.from({ length: destinationCount }, () => null);
  for (const raw of body as unknown[]) {
    if (typeof raw !== 'object' || raw === null) continue;
    const element = raw as { destinationIndex?: unknown; status?: { code?: unknown }; condition?: unknown; duration?: unknown };
    const index = element.destinationIndex ?? 0;
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= destinationCount) continue;
    if (element.status?.code) continue;
    if (element.condition !== 'ROUTE_EXISTS') continue;
    seconds[index] = parseDuration(element.duration);
  }
  return seconds;
}

/**
 * One route-matrix call. Throws on no answer within `timeoutMs`, a non-2xx answer
 * or an unreadable body: each of these counts as one failure for the breaker.
 */
export async function fetchRouteMatrix(
  fetchFn: FetchLike,
  options: { baseUrl: string; apiKey: string | null; timeoutMs: number },
  origin: LatLon,
  destinations: LatLon[],
): Promise<Array<number | null>> {
  const response = await fetchFn(`${options.baseUrl.replace(/\/$/, '')}${ROUTE_MATRIX_PATH}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-goog-fieldmask': FIELD_MASK,
      ...(options.apiKey ? { 'x-goog-api-key': options.apiKey } : {}),
    },
    body: JSON.stringify(routeMatrixBody(origin, destinations)),
    // Covers reading the body too: a provider that stalls mid-answer also fails in time.
    signal: AbortSignal.timeout(options.timeoutMs),
  });
  if (!response.ok) throw new Error(`The route matrix answered ${response.status}`);
  return parseRouteMatrix(await response.json(), destinations.length);
}
