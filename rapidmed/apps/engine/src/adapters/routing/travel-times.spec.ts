import type { LatLon } from '@rapidmed/contracts';
import { toCell } from './geo-cell.js';
import { type QuotaGuard, type RoutingSettings, straightLineSeconds, TravelTimes } from './travel-times.js';

const MIN = 60_000;
const SETTINGS: RoutingSettings = {
  baseUrl: 'http://fake-maps',
  apiKey: null,
  timeoutMs: 50,
  breakerFailures: 3,
  probeMs: 30_000,
  cacheFreshMs: 5 * MIN,
  cacheMaxAgeMs: 30 * MIN,
};

const ORIGIN: LatLon = { lat: 31.2001, lon: 29.9187 };
const HOSPITALS = Array.from({ length: 8 }, (_, i) => ({
  hospital_id: `h-${String(i + 1).padStart(2, '0')}`,
  location: { lat: 31.18 + i * 0.01, lon: 29.9 + i * 0.01 },
}));

/** A stand-in maps provider: "up" answers 100 s, 101 s, ...; "down" refuses; "hang" never answers. */
function fakeProvider() {
  const state = { mode: 'up' as 'up' | 'down' | 'hang', bodies: [] as Array<{ origins: unknown[]; destinations: unknown[] }> };
  const fetch = async (_url: string, init: RequestInit): Promise<Response> => {
    const body = JSON.parse(String(init.body)) as { origins: unknown[]; destinations: unknown[] };
    state.bodies.push(body);
    if (state.mode === 'down') throw new TypeError('fetch failed');
    if (state.mode === 'hang') {
      return new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(init.signal?.reason)));
    }
    const answer = body.destinations.map((_d, index) => ({ destinationIndex: index, status: {}, condition: 'ROUTE_EXISTS', duration: `${100 + index}s` }));
    return new Response(JSON.stringify(answer), { status: 200 });
  };
  return { state, fetch };
}

function setUp(quota: QuotaGuard = { take: async () => true }) {
  const provider = fakeProvider();
  let now = 1_000_000;
  const tasks: Array<{ run: () => void; ms: number; cancelled: boolean }> = [];
  const logs: string[] = [];
  const routing = new TravelTimes({
    settings: SETTINGS,
    quota,
    fetch: provider.fetch,
    now: () => now,
    schedule: (run, ms) => {
      const task = { run, ms, cancelled: false };
      tasks.push(task);
      return () => {
        task.cancelled = true;
      };
    },
    log: (line) => logs.push(line),
  });
  return {
    routing,
    provider,
    tasks,
    logs,
    advance: (ms: number) => {
      now += ms;
    },
    ask: (origin = ORIGIN, cacheOnly = false) => routing.travelTimes({ origin, destinations: HOSPITALS, cacheOnly }),
  };
}

describe('TravelTimes (routing adapter tactics, ADR-004)', () => {
  it('answers live times from one call of 8 elements, sending only the cell middle', async () => {
    const { ask, provider, routing } = setUp();
    const times = await ask();
    expect(times.map((t) => t.travel_time_s)).toEqual([100, 101, 102, 103, 104, 105, 106, 107]);
    expect(times.every((t) => !t.estimated)).toBe(true);
    expect(routing.providerCalls).toBe(1);
    expect(provider.state.bodies[0]!.destinations).toHaveLength(8);
    const center = toCell(ORIGIN).center;
    expect(provider.state.bodies[0]!.origins).toEqual([{ waypoint: { location: { latLng: { latitude: center.lat, longitude: center.lon } } } }]);
    expect(center).not.toEqual(ORIGIN);
  });

  it('uses a cached time up to 5 minutes old instead of calling again, for the whole 1 km cell', async () => {
    const { ask, routing, advance } = setUp();
    await ask();
    advance(4 * MIN);
    const nearby = { lat: ORIGIN.lat + 0.00001, lon: ORIGIN.lon + 0.00001 };
    const times = await ask(toCell(nearby).key === toCell(ORIGIN).key ? nearby : ORIGIN);
    expect(routing.providerCalls).toBe(1);
    expect(times.every((t) => !t.estimated)).toBe(true);
    advance(2 * MIN); // now 6 minutes old: ask again
    await ask();
    expect(routing.providerCalls).toBe(2);
  });

  it('opens the breaker on the third failure; after that no request calls the provider (QAS-2)', async () => {
    const { ask, provider, routing, tasks, logs } = setUp();
    provider.state.mode = 'down';
    for (let i = 0; i < 3; i++) {
      const times = await ask();
      expect(times.every((t) => t.estimated)).toBe(true);
    }
    expect(routing.breakerState).toBe('open');
    expect(routing.providerCalls).toBe(3);
    expect(logs.join('\n')).toContain('circuit breaker open');

    for (let i = 0; i < 20; i++) await ask();
    expect(routing.providerCalls).toBe(3);
    expect(tasks.filter((t) => !t.cancelled)).toHaveLength(1);
    expect(tasks[0]!.ms).toBe(30_000);
  });

  it('falls back to a cached time up to 30 minutes old, else the straight-line estimate, both "estimated"', async () => {
    const { ask, provider, advance } = setUp();
    await ask(); // caches 100..107 s
    advance(10 * MIN);
    provider.state.mode = 'down';
    const cached = await ask();
    expect(cached.map((t) => t.travel_time_s)).toEqual([100, 101, 102, 103, 104, 105, 106, 107]);
    expect(cached.every((t) => t.estimated)).toBe(true);

    advance(25 * MIN); // 35 minutes old: too old even for the fallback
    const straight = await ask();
    expect(straight[0]).toEqual({ hospital_id: 'h-01', travel_time_s: straightLineSeconds(ORIGIN, HOSPITALS[0]!.location), estimated: true });
  });

  it('counts a call with no answer within the time-out as a failure', async () => {
    const { ask, provider, routing } = setUp();
    provider.state.mode = 'hang';
    const started = Date.now();
    const times = await ask();
    expect(Date.now() - started).toBeLessThan(1000);
    expect(times.every((t) => t.estimated)).toBe(true);
    await ask();
    await ask();
    expect(routing.breakerState).toBe('open');
  });

  it('probes on the timer while open, and the first answer closes the breaker (recovery)', async () => {
    const { ask, provider, routing, tasks } = setUp();
    provider.state.mode = 'down';
    for (let i = 0; i < 3; i++) await ask();

    // The timer fires (here: by hand). Still down, so it stays open and plans the next probe.
    const planned = tasks.length;
    await routing.probe();
    expect(routing.breakerState).toBe('open');
    expect(tasks).toHaveLength(planned + 1);
    expect(tasks.at(-1)!.ms).toBe(30_000);

    provider.state.mode = 'up';
    await routing.probe();
    expect(routing.breakerState).toBe('closed');
    expect(provider.state.bodies.at(-1)!.destinations).toHaveLength(1); // a probe asks for one element only
    const times = await ask();
    expect(times.every((t) => !t.estimated)).toBe(true);
  });

  it('does not call the provider when the monthly quota is used up, and does not open the breaker', async () => {
    const { ask, routing } = setUp({ take: async () => false });
    const times = await ask();
    expect(routing.providerCalls).toBe(0);
    expect(times.every((t) => t.estimated)).toBe(true);
    expect(routing.breakerState).toBe('closed');
  });

  it('asks the quota for the uncached destinations only', async () => {
    const asked: number[] = [];
    const { routing } = setUp({ take: async (n) => (asked.push(n), true) });
    await routing.travelTimes({ origin: ORIGIN, destinations: HOSPITALS.slice(0, 3) });
    await routing.travelTimes({ origin: ORIGIN, destinations: HOSPITALS });
    expect(asked).toEqual([3, 5]);
  });

  it('never calls the provider for a cache-only request (arrival times and next best)', async () => {
    const { ask, routing } = setUp();
    const times = await ask(ORIGIN, true);
    expect(routing.providerCalls).toBe(0);
    expect(times.every((t) => t.estimated)).toBe(true);
  });

  it('with one computeRoutes call per hospital, a late hospital gets an estimate and the rest stay live', async () => {
    const logs: string[] = [];
    const routing = new TravelTimes({
      settings: { ...SETTINGS, method: 'routes' },
      quota: { take: async () => true },
      fetch: async (_url, init) => {
        const destination = (JSON.parse(String(init.body)) as { destination: { location: { latLng: { latitude: number } } } }).destination;
        if (destination.location.latLng.latitude === HOSPITALS[2]!.location.lat) {
          return new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(init.signal?.reason)));
        }
        return new Response(JSON.stringify({ routes: [{ duration: '300s' }] }), { status: 200 });
      },
      log: (line) => logs.push(line),
    });
    const times = await routing.travelTimes({ origin: ORIGIN, destinations: HOSPITALS });
    expect(times.filter((t) => t.estimated).map((t) => t.hospital_id)).toEqual(['h-03']);
    expect(times.filter((t) => !t.estimated)).toHaveLength(7);
    expect(times[2]!.travel_time_s).toBe(straightLineSeconds(ORIGIN, HOSPITALS[2]!.location));
    expect(routing.breakerState).toBe('closed');
    expect(logs).toEqual([`The maps provider answered 7 of 8 hospitals in time; 1 got no answer (no answer within ${SETTINGS.timeoutMs} ms) and use estimates`]);
    routing.stop();
  });

  it('logs why a whole answer failed before the breaker opens, so an "estimated" list can be explained', async () => {
    const { ask, provider, logs } = setUp();
    provider.state.mode = 'down';
    await ask();
    expect(logs).toEqual(['The maps provider gave no travel times (fetch failed): these 8 are cached or straight-line estimates']);
  });

  it('stop() cancels the probe', async () => {
    const { ask, provider, routing, tasks } = setUp();
    provider.state.mode = 'down';
    for (let i = 0; i < 3; i++) await ask();
    routing.stop();
    expect(tasks.every((t) => t.cancelled)).toBe(true);
  });
});
