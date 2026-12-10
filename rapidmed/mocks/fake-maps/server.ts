/**
 * Fake maps service: a stand-in for the Google Routes API (SAD Table 12, I5): the route
 * matrix and computeRoutes.
 * Owner: Omar (Feature 1). It answers in Google's shape, and a test or a demo can
 * switch it off or slow it down on purpose (QAS-2) and count the calls it got.
 *
 * Run: node server.ts   (Node 22.18+ runs TypeScript directly)
 *   PORT      port to listen on (default 4001; 0 picks a free one and prints it)
 *   MODE      up | slow | down at start (default up)
 *   DELAY_MS  wait this long before each answer (default 0; "slow" waits 5000 unless set)
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

type LatLon = { lat: number; lon: number };
type Mode = 'up' | 'slow' | 'down';

const MODES: Mode[] = ['up', 'slow', 'down'];
const SLOW_DELAY_MS = 5000;

const state = {
  mode: (MODES.includes(process.env.MODE as Mode) ? process.env.MODE : 'up') as Mode,
  delayMs: Number(process.env.DELAY_MS ?? 0),
  /** Calls received (route matrix and computeRoutes), and their elements (origins x destinations). */
  requests: 0,
  elements: 0,
};

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}

/** Straight-line distance in metres. */
function distanceM(a: LatLon, b: LatLon): number {
  const r = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(h));
}

/** Reads { waypoint: { location: { latLng: { latitude, longitude } } } }. */
function point(waypoint: unknown): LatLon {
  const latLng = (waypoint as { waypoint?: { location?: { latLng?: { latitude?: number; longitude?: number } } } })?.waypoint?.location?.latLng;
  if (typeof latLng?.latitude !== 'number' || typeof latLng?.longitude !== 'number') {
    throw new Error('Each waypoint needs location.latLng.latitude and longitude');
  }
  return { lat: latLng.latitude, lon: latLng.longitude };
}

/** Road distance and time between two points: straight line x 1.3, at about 40 km/h. */
function drive(origin: LatLon, destination: LatLon): { metres: number; seconds: number } {
  const metres = distanceM(origin, destination) * 1.3; // roads are longer than a straight line
  return { metres: Math.round(metres), seconds: Math.round(metres / 11) }; // about 40 km/h in city traffic
}

/** Like Google's computeRoutes: one route, or {} when there is none. */
function computeRoutes(body: { origin?: unknown; destination?: unknown }): unknown {
  const origin = point({ waypoint: body.origin });
  const destination = point({ waypoint: body.destination });
  const { metres, seconds } = drive(origin, destination);
  return { routes: [{ distanceMeters: metres, duration: `${seconds}s` }] };
}

/** Like Google: one element per origin and destination; proto3 JSON leaves out zero indexes. */
function routeMatrix(body: { origins?: unknown[]; destinations?: unknown[] }): unknown[] {
  const origins = (body.origins ?? []).map(point);
  const destinations = (body.destinations ?? []).map(point);
  if (origins.length === 0 || destinations.length === 0) throw new Error('Send at least one origin and one destination');
  const elements: unknown[] = [];
  origins.forEach((origin, originIndex) => {
    destinations.forEach((destination, destinationIndex) => {
      const { metres, seconds } = drive(origin, destination);
      elements.push({
        ...(originIndex ? { originIndex } : {}),
        ...(destinationIndex ? { destinationIndex } : {}),
        status: {},
        condition: 'ROUTE_EXISTS',
        distanceMeters: metres,
        duration: `${seconds}s`,
      });
    });
  });
  return elements;
}

const server = createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && req.url === '/health') {
      return send(res, 200, { status: 'ok', service: 'fake-maps', mode: state.mode });
    }

    // Test and demo switches (not part of Google's API).
    if (req.method === 'GET' && req.url === '/stats') {
      return send(res, 200, { mode: state.mode, delay_ms: state.delayMs, requests: state.requests, elements: state.elements });
    }
    if (req.method === 'POST' && req.url === '/control') {
      const body = (await readJson(req)) as { mode?: Mode; delay_ms?: number; reset_stats?: boolean };
      if (body.mode !== undefined) {
        if (!MODES.includes(body.mode)) return send(res, 400, { error: `mode must be one of ${MODES.join(', ')}` });
        state.mode = body.mode;
      }
      if (body.delay_ms !== undefined) state.delayMs = Math.max(0, Number(body.delay_ms) || 0);
      if (body.reset_stats) Object.assign(state, { requests: 0, elements: 0 });
      console.log(`fake-maps: mode ${state.mode}, delay ${state.delayMs} ms`);
      return send(res, 200, { mode: state.mode, delay_ms: state.delayMs, requests: state.requests, elements: state.elements });
    }

    const isMatrix = req.url === '/distanceMatrix/v2:computeRouteMatrix';
    const isRoutes = req.url === '/directions/v2:computeRoutes';
    if (req.method === 'POST' && (isMatrix || isRoutes)) {
      const body = (await readJson(req)) as { origins?: unknown[]; destinations?: unknown[]; origin?: unknown; destination?: unknown };
      state.requests += 1;
      state.elements += isMatrix ? (body.origins?.length ?? 0) * (body.destinations?.length ?? 0) : 1;
      if (state.mode === 'down') return send(res, 503, { error: { code: 503, message: 'The service is currently unavailable.', status: 'UNAVAILABLE' } });
      if (!req.headers['x-goog-fieldmask']) {
        return send(res, 400, { error: { code: 400, message: 'FieldMask is a required parameter.', status: 'INVALID_ARGUMENT' } });
      }
      const answer = isMatrix ? routeMatrix(body) : computeRoutes(body);
      const delay = state.mode === 'slow' && state.delayMs === 0 ? SLOW_DELAY_MS : state.delayMs;
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
      if (!res.destroyed) send(res, 200, answer);
      return;
    }

    send(res, 404, { error: 'not found' });
  } catch (error) {
    send(res, 400, { error: { code: 400, message: String(error instanceof Error ? error.message : error), status: 'INVALID_ARGUMENT' } });
  }
});

function onListening(): void {
  console.log(`fake-maps listening on port ${(server.address() as AddressInfo).port} (mode ${state.mode})`);
}

// HOST=127.0.0.1 keeps it on this computer only (RapidMed.exe); unset, every interface (Docker).
const port = Number(process.env.PORT ?? 4001);
if (process.env.HOST) server.listen(port, process.env.HOST, onListening);
else server.listen(port, onListening);
