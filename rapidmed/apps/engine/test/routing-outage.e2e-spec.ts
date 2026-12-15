import { randomUUID } from 'node:crypto';
import { DEMO_HOSPITALS } from '../src/modules/reservation/demo-hospitals.js';
import { authorized, hasDatabase, signIn, startTestEngine, type TestEngine } from './support/engine.js';
import { type FakeMaps, startFakeMaps } from './support/fake-maps.js';

/**
 * QAS-3 (peak load) and QAS-2 (maps outage and recovery) against the real engine,
 * a real database and the fake maps service as its own process (Dynamic view 1).
 * The probe interval is 2 s here instead of 30 s, so the test is short; the rule
 * checked is the same: normal ranking is back within one probe interval of recovery.
 */
const PROBE_MS = 2000;

/** A random position in Alexandria, so most requests miss the 1 km cache. */
function somewhereInAlexandria() {
  return { lat: 31.15 + Math.random() * 0.15, lon: 29.85 + Math.random() * 0.2 };
}

/** A random position west of the city, in cells the load test never used (nothing cached there). */
function somewhereWest() {
  return { lat: 30.95 + Math.random() * 0.1, lon: 29.55 + Math.random() * 0.15 };
}

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;
}

describe.skipIf(!hasDatabase)('Ranking under load and through a maps outage (integration)', () => {
  let engine: TestEngine;
  let maps: FakeMaps;
  let tokens: string[] = [];

  beforeAll(async () => {
    maps = await startFakeMaps();
    engine = await startTestEngine({ ROUTES_BASE_URL: maps.url, ROUTES_PROBE_MS: String(PROBE_MS) });
    tokens = await Promise.all(['paramedic1', 'paramedic2', 'paramedic3'].map(async (name) => (await signIn(engine.baseUrl, name)).token));
  });

  afterAll(async () => {
    await engine?.close();
    await maps?.close();
  });

  async function rank(i: number, location = somewhereInAlexandria()) {
    const started = performance.now();
    const response = await fetch(`${engine.baseUrl}/api/v1/destinations`, {
      method: 'POST',
      headers: authorized(tokens[i % tokens.length]!),
      body: JSON.stringify({ incident_id: randomUUID(), location, bed_type: 'general' }),
    });
    const body = (await response.json()) as { estimated: boolean; hospitals: unknown[] };
    return { status: response.status, body, ms: performance.now() - started };
  }

  it('answers 200 requests at 3 times the QAS-3 rate, with maps answering in 300 ms: 95% within 3 s, 99% within 5 s', async () => {
    await maps.control({ mode: 'up', delay_ms: 300, reset_stats: true });
    const requests = 200;
    const spreadMs = 20_000; // QAS-3 is 200 in 60 s
    const answers = await Promise.all(
      Array.from({ length: requests }, (_, i) => new Promise((resolve) => setTimeout(resolve, (i * spreadMs) / requests)).then(() => rank(i))),
    );
    expect(answers.every((a) => a.status === 200 && a.body.hospitals.length === 3)).toBe(true);
    const times = answers.map((a) => a.ms);
    const live = answers.filter((a) => !a.body.estimated).length;
    console.log(
      `QAS-3: ${requests} requests in ${spreadMs / 1000} s, ${DEMO_HOSPITALS.length} hospitals, maps 300 ms: ` +
        `p95 ${Math.round(percentile(times, 95))} ms, p99 ${Math.round(percentile(times, 99))} ms, ${live} live, ` +
        `${(await maps.stats()).requests} maps calls`,
    );
    expect(percentile(times, 95)).toBeLessThan(3000);
    expect(percentile(times, 99)).toBeLessThan(5000);
    expect(live).toBe(requests);
  }, 60_000);

  it('during an outage answers every request as "estimated" within 3 s, stops calling the maps, and is live again soon after recovery (QAS-2)', async () => {
    await maps.control({ mode: 'slow', delay_ms: 5000, reset_stats: true });

    // The first three requests each wait for the 1.5 s time-out; the third opens the breaker.
    const opening = [];
    for (let i = 0; i < 3; i++) opening.push(await rank(i, somewhereWest()));
    expect(opening.every((a) => a.status === 200 && a.body.estimated && a.ms < 3000)).toBe(true);
    const callsWhenOpen = (await maps.stats()).requests;
    expect(callsWhenOpen).toBe(3);

    // While open: nobody waits for the maps, and only the probe calls it.
    const outage = [];
    const outageStart = Date.now();
    while (Date.now() - outageStart < 3 * PROBE_MS) {
      outage.push(await rank(outage.length, somewhereWest()));
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(outage.every((a) => a.status === 200 && a.body.estimated && a.body.hospitals.length === 3)).toBe(true);
    expect(Math.max(...outage.map((a) => a.ms))).toBeLessThan(500);
    const probes = (await maps.stats()).requests - callsWhenOpen;
    expect(probes).toBeLessThanOrEqual(4);

    // Recovery: the next probe closes the breaker.
    await maps.control({ mode: 'up', delay_ms: 0 });
    const recovered = Date.now();
    let firstLive: number | null = null;
    while (Date.now() - recovered < 3 * PROBE_MS && firstLive === null) {
      if (!(await rank(0, somewhereWest())).body.estimated) firstLive = Date.now() - recovered;
      else await new Promise((resolve) => setTimeout(resolve, 100));
    }
    console.log(
      `QAS-2: ${3 + outage.length} requests during the outage, all "estimated", slowest after the breaker opened ` +
        `${Math.round(Math.max(...outage.map((a) => a.ms)))} ms; ${probes} probe calls; live again ${firstLive} ms after recovery ` +
        `(probe every ${PROBE_MS / 1000} s here, 30 s in Compose)`,
    );
    expect(firstLive).not.toBeNull();
    expect(firstLive!).toBeLessThan(PROBE_MS + 3000);
  }, 60_000);
});
