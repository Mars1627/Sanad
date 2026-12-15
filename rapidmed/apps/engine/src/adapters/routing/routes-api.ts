import type { LatLon } from '@rapidmed/contracts';

/**
 * The Google Routes API (SAD Table 12, I5), which the fake maps service answers in
 * the same shape. Two ways to ask, chosen by ROUTES_METHOD:
 *   matrix: POST {base}/distanceMatrix/v2:computeRouteMatrix, one origin and up to
 *           8 destinations in one call (at most 8 billed elements);
 *   routes: POST {base}/directions/v2:computeRoutes, one call per destination, all at
 *           once, for a Google key that has Compute Routes but not the route matrix.
 * Both send the same origin and destinations and are billed per destination.
 */
export const ROUTE_MATRIX_PATH = '/distanceMatrix/v2:computeRouteMatrix';
export const COMPUTE_ROUTES_PATH = '/directions/v2:computeRoutes';

export type RoutesMethod = 'matrix' | 'routes';

/** Google requires a field mask. Keep "status" in it, or failed elements look fine. */
export const FIELD_MASK = 'originIndex,destinationIndex,status,condition,distanceMeters,duration';
/** The field mask for computeRoutes: only the first route's time and length. */
export const ROUTES_FIELD_MASK = 'routes.duration,routes.distanceMeters';

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface RoutesCallOptions {
  baseUrl: string;
  apiKey: string | null;
  timeoutMs: number;
  /**
   * computeRoutes only: told when some hospitals got no answer while others did, with how
   * many, out of how many, and the first error. Those hospitals get an estimate; the
   * answers that came are kept.
   */
  onMissed?: (missed: number, asked: number, firstError: unknown) => void;
}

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
  options: RoutesCallOptions,
  origin: LatLon,
  destinations: LatLon[],
): Promise<Array<number | null>> {
  const response = await fetchFn(`${options.baseUrl.replace(/\/$/, '')}${ROUTE_MATRIX_PATH}`, {
    method: 'POST',
    headers: googleHeaders(FIELD_MASK, options.apiKey),
    body: JSON.stringify(routeMatrixBody(origin, destinations)),
    // Covers reading the body too: a provider that stalls mid-answer also fails in time.
    signal: AbortSignal.timeout(options.timeoutMs),
  });
  if (!response.ok) throw await failureFrom(response, 'The route matrix');
  return parseRouteMatrix(await response.json(), destinations.length);
}

export function computeRoutesBody(origin: LatLon, destination: LatLon): unknown {
  const waypoint = (point: LatLon) => ({ location: { latLng: { latitude: point.lat, longitude: point.lon } } });
  return {
    origin: waypoint(origin),
    destination: waypoint(destination),
    travelMode: 'DRIVE',
    routingPreference: 'TRAFFIC_AWARE',
  };
}

/**
 * Reads a computeRoutes answer: the first route's duration in whole seconds, or null
 * when Google found no route (it then answers `{}`), so that destination gets an estimate.
 */
export function parseComputeRoutes(body: unknown): number | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new Error('The computeRoutes answer is not an object');
  }
  const routes = (body as { routes?: unknown }).routes;
  if (!Array.isArray(routes) || routes.length === 0) return null;
  return parseDuration((routes[0] as { duration?: unknown } | null)?.duration);
}

/**
 * One computeRoutes call per destination, all sent at once under one `timeoutMs`.
 * Each hospital stands on its own: the answers that come in time are kept, and only a
 * hospital whose call is late, refused or unreadable gets null (then an estimate). So one
 * slow answer out of 8 no longer turns the whole list into estimates. Only when no call
 * answers at all (no network, a refused key, the quota spent) does it throw, which counts
 * as one failure for the breaker.
 */
export async function fetchRoutesOneByOne(
  fetchFn: FetchLike,
  options: RoutesCallOptions,
  origin: LatLon,
  destinations: LatLon[],
): Promise<Array<number | null>> {
  const url = `${options.baseUrl.replace(/\/$/, '')}${COMPUTE_ROUTES_PATH}`;
  const signal = AbortSignal.timeout(options.timeoutMs);
  const settled = await Promise.allSettled(
    destinations.map(async (destination) => {
      const response = await fetchFn(url, {
        method: 'POST',
        headers: googleHeaders(ROUTES_FIELD_MASK, options.apiKey),
        body: JSON.stringify(computeRoutesBody(origin, destination)),
        signal,
      });
      if (!response.ok) throw await failureFrom(response, 'computeRoutes');
      return parseComputeRoutes(await response.json());
    }),
  );
  const failures = settled.flatMap((result) => (result.status === 'rejected' ? [result.reason as unknown] : []));
  if (failures.length > 0 && failures.length === settled.length) throw failures[0];
  if (failures.length > 0) options.onMissed?.(failures.length, settled.length, failures[0]);
  return settled.map((result) => (result.status === 'fulfilled' ? result.value : null));
}

/**
 * A short reason for the logs: "no answer within 1500 ms" instead of the abort message,
 * and Google's status word after the HTTP status (429 RESOURCE_EXHAUSTED: quota spent).
 */
export function describeFailure(error: unknown, timeoutMs: number): string {
  if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) return `no answer within ${timeoutMs} ms`;
  const message = error instanceof Error ? error.message : String(error);
  return / 429\b/.test(message) ? `${message}: Google's quota for this key is used up for now` : message;
}

/** Asks the provider the way ROUTES_METHOD says. */
export function fetchTravelSeconds(
  method: RoutesMethod,
  fetchFn: FetchLike,
  options: RoutesCallOptions,
  origin: LatLon,
  destinations: LatLon[],
): Promise<Array<number | null>> {
  return method === 'routes'
    ? fetchRoutesOneByOne(fetchFn, options, origin, destinations)
    : fetchRouteMatrix(fetchFn, options, origin, destinations);
}

/** "computeRoutes answered 429 RESOURCE_EXHAUSTED": the HTTP status and, when Google sends one, its status word. */
async function failureFrom(response: Response, what: string): Promise<Error> {
  const body = (await response.json().catch(() => null)) as GoogleError | GoogleError[] | null;
  const status = (Array.isArray(body) ? body[0] : body)?.error?.status;
  return new Error(`${what} answered ${response.status}${typeof status === 'string' ? ` ${status}` : ''}`);
}

interface GoogleError {
  error?: { status?: unknown };
}

function googleHeaders(fieldMask: string, apiKey: string | null): Record<string, string> {
  return {
    'content-type': 'application/json',
    'x-goog-fieldmask': fieldMask,
    ...(apiKey ? { 'x-goog-api-key': apiKey } : {}),
  };
}
