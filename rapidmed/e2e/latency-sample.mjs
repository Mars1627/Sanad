/**
 * Latency sample on the running stack (`docker compose up`, or RapidMed.exe): how long a crew
 * waits for the top 3 hospitals (QAS-3) and for a break-glass summary (QAS-5), with whatever
 * maps provider the engine is set to use (the fake maps, or Google with a key).
 *
 *   node e2e/latency-sample.mjs
 *
 * Settings: APP_URL (http://localhost:8080), RANKINGS (40: each from its own 1 km cell around
 * Alexandria, so every one asks the maps provider instead of the cache; with Google each costs
 * up to 8 route requests), SPACING_MS (1500 between rankings; Google may answer 429 when a
 * key's per-minute quota is passed), BREAK_GLASS (50: back to back, all within Sanad's 60 calls
 * a minute, so none waits for the limiter).
 * It prints the 50th, 95th and 99th percentiles and how many rankings were live.
 */
import { randomUUID } from 'node:crypto';

const APP_URL = process.env.APP_URL ?? 'http://localhost:8080';
const API = `${APP_URL}/api/v1`;
const RANKINGS = Number(process.env.RANKINGS ?? 40);
const SPACING_MS = Number(process.env.SPACING_MS ?? 1500);
const BREAK_GLASS = Number(process.env.BREAK_GLASS ?? 50);

async function call(path, { method = 'GET', token, body } = {}) {
  const started = performance.now();
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data, ms: performance.now() - started };
}

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

function summary(name, values) {
  const r = (v) => `${Math.round(v)} ms`;
  return `${name}: ${values.length} requests, p50 ${r(percentile(values, 50))}, p95 ${r(percentile(values, 95))}, p99 ${r(percentile(values, 99))}, slowest ${r(Math.max(...values))}`;
}

async function main() {
  const login = await call('/auth/login', { method: 'POST', body: { username: 'paramedic1', password: 'rapidmed-demo' } });
  if (login.status !== 200) throw new Error(`sign-in answered ${login.status}`);
  const token = login.data.access_token;
  const deviceId = randomUUID();
  const incidentId = randomUUID();
  const opened = await call('/entries', {
    method: 'POST',
    token,
    body: {
      device_id: deviceId,
      entries: [
        { entry_id: randomUUID(), seq: 1, incident_id: incidentId, recorded_at: new Date().toISOString(), kind: 'incident_opened', payload: {} },
        { entry_id: randomUUID(), seq: 2, incident_id: incidentId, recorded_at: new Date().toISOString(), kind: 'patient_identified', payload: { patient_ref: 'P-1031' } },
      ],
    },
  });
  if (opened.status !== 200) throw new Error(`POST /entries answered ${opened.status}`);

  console.log(`Latency sample against ${APP_URL}`);
  const ranking = [];
  let live = 0;
  for (let i = 0; i < RANKINGS; i += 1) {
    // a grid of points about 1.6 km apart over central Alexandria: each in its own cache cell
    const location = { lat: 31.17 + (i % 8) * 0.015, lon: 29.88 + Math.floor(i / 8) * 0.025 };
    const res = await call('/destinations', { method: 'POST', token, body: { incident_id: incidentId, location, bed_type: 'general' } });
    if (res.status !== 200) throw new Error(`POST /destinations answered ${res.status}`);
    ranking.push(res.ms);
    if (!res.data.estimated) live += 1;
    if (i < RANKINGS - 1) await new Promise((resolve) => setTimeout(resolve, SPACING_MS));
  }
  if (RANKINGS > 0) console.log(`${summary('Top 3 hospitals (QAS-3)', ranking)}; ${live} of ${RANKINGS} live, the rest estimated`);

  const glass = [];
  for (let i = 0; i < BREAK_GLASS; i += 1) {
    const res = await call('/summaries/break-glass', {
      method: 'POST',
      token,
      body: { patient_ref: 'P-1031', incident_id: incidentId, reason: 'Patient unconscious, latency sample' },
    });
    if (res.status !== 200) throw new Error(`break-glass answered ${res.status} ${JSON.stringify(res.data)}`);
    glass.push(res.ms);
  }
  if (BREAK_GLASS > 0) console.log(summary('Break-glass summary (QAS-5)', glass));
}

main().catch((error) => {
  console.error(`✗ ${error.message}`);
  process.exit(1);
});
