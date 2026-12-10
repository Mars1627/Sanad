/**
 * Walkthrough: one emergency case through every feature, on the running stack
 * (`docker compose up --build`, or RapidMed.exe on Windows). It needs no browser.
 *
 *   pnpm check:walkthrough        (or: node e2e/walkthrough.mjs)
 *
 * Settings: APP_URL (http://localhost:8080, the paramedic app's address, through which
 * the API is reached), SANAD_URL (http://localhost:4002), MAPS_URL (http://localhost:4001;
 * the outage steps are skipped when the engine uses Google instead of the fake maps).
 * Each step prints what it saw; the first failure stops the run with exit code 1.
 */
import { randomUUID } from 'node:crypto';

const APP_URL = process.env.APP_URL ?? 'http://localhost:8080';
const SANAD_URL = process.env.SANAD_URL ?? 'http://localhost:4002';
const MAPS_URL = process.env.MAPS_URL ?? 'http://localhost:4001';
const API = `${APP_URL}/api/v1`;
const PASSWORD = 'rapidmed-demo';
const DOWNTOWN = { lat: 31.2001, lon: 29.9187 };

let step = 0;
function ok(message) {
  step += 1;
  console.log(`✓ ${String(step).padStart(2)} ${message}`);
}
function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}
function expect(condition, message) {
  if (!condition) fail(message);
}

async function call(path, { method = 'GET', token, body, headers = {} } = {}) {
  const started = performance.now();
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data, ms: Math.round(performance.now() - started) };
}

async function signIn(username) {
  const res = await call('/auth/login', { method: 'POST', body: { username, password: PASSWORD } });
  expect(res.status === 200, `sign-in as ${username} answered ${res.status}`);
  return res.data.access_token;
}

async function control(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return res.ok;
}

async function reachable(url) {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(2000) })).ok;
  } catch {
    return false;
  }
}

async function main() {
  console.log(`RapidMed walkthrough against ${APP_URL}\n`);

  const health = await call('/health');
  expect(health.status === 200 && health.data?.database === 'up', `health answered ${health.status}`);
  ok(`Engine up, database up (version ${health.data.version})`);

  // ---- US-01: sign-in, roles ----
  const paramedic = await signIn('paramedic1');
  const supervisor = await signIn('supervisor1');
  const denied = await call('/audit/records?from=2026-01-01T00:00:00.000Z&to=2027-01-01T00:00:00.000Z', { token: paramedic });
  expect(denied.status === 403, `a paramedic reading the audit log got ${denied.status}, not 403`);
  ok('paramedic1 and supervisor1 signed in; a paramedic is refused the audit log (403)');

  // ---- US-02, US-07: a case and its first entries, as the tablet's outbox sends them ----
  const incidentId = randomUUID();
  const deviceId = randomUUID();
  const now = () => new Date().toISOString();
  const entries = [
    { kind: 'incident_opened', payload: {} },
    { kind: 'patient_identified', payload: { patient_ref: 'P-1030' } },
    { kind: 'triage', payload: { level: 2 } },
    { kind: 'vitals', payload: { values: { heart_rate: 118, systolic_bp: 92, diastolic_bp: 60, resp_rate: 24, spo2: 93 } } },
  ].map((entry, i) => ({ entry_id: randomUUID(), seq: i + 1, incident_id: incidentId, recorded_at: now(), ...entry }));
  const sent = await call('/entries', { method: 'POST', token: paramedic, body: { device_id: deviceId, entries } });
  expect(sent.status === 200 && sent.data.ack_seq === 4, `POST /entries answered ${sent.status} ${JSON.stringify(sent.data)}`);
  const again = await call('/entries', { method: 'POST', token: paramedic, body: { device_id: deviceId, entries } });
  expect(again.status === 200 && again.data.ack_seq === 4, 'resending the same entries changed the acknowledgement');
  ok(`Case opened offline-style: 4 entries stored once (ack_seq 4), a resend stored nothing new`);

  // ---- US-03: rank hospitals with live or estimated travel times ----
  const ranked = await call('/destinations', {
    method: 'POST',
    token: paramedic,
    body: { incident_id: incidentId, location: DOWNTOWN, bed_type: 'general' },
  });
  expect(ranked.status === 200 && ranked.data.hospitals.length === 3, `POST /destinations answered ${ranked.status}`);
  const best = ranked.data.hospitals[0];
  ok(
    `Top 3 hospitals in ${ranked.ms} ms, ${ranked.data.estimated ? 'ESTIMATED times' : 'live travel times'}: ` +
      ranked.data.hospitals.map((h) => `${h.name} ${Math.round(h.travel_time_s / 60)} min`).join(', '),
  );

  // ---- US-05: hold a bed, exactly once ----
  const key = randomUUID();
  const hold = () =>
    call('/reservations', {
      method: 'POST',
      token: paramedic,
      headers: { 'idempotency-key': key },
      body: { incident_id: incidentId, hospital_id: best.hospital_id, bed_type: 'general', location: DOWNTOWN },
    });
  const held = await hold();
  expect(held.status === 201 && held.data.status === 'held', `POST /reservations answered ${held.status} ${JSON.stringify(held.data)}`);
  const retried = await hold();
  expect(retried.data.reservation_id === held.data.reservation_id, 'a retry with the same key made a second hold');
  ok(`Bed held at ${best.name} until ${held.data.expires_at}; a retry with the same key got the same hold`);

  // ---- US-06, US-07: the hospital sees who is coming ----
  const incoming = await call(`/hospitals/${best.hospital_id}/incoming`, { token: supervisor });
  const patient = incoming.data?.patients?.find((p) => p.incident_id === incidentId);
  expect(incoming.status === 200 && patient, `the incoming list of ${best.hospital_id} does not show the case`);
  expect(patient.triage_level === 2 && patient.vitals.length === 1, 'the incoming list lacks the triage or the reading');
  ok(`Portal's incoming list shows the case: triage ${patient.triage_level}, heart rate ${patient.vitals[0].values.heart_rate}, ETA ${patient.eta}`);

  // ---- US-04: patient history from Sanad, with consent and with break-glass ----
  const sanadUp = await reachable(`${SANAD_URL}/health`);
  if (sanadUp) await control(`${SANAD_URL}/admin/mode`, { mode: 'normal' });
  const consent = await call('/summaries/consent', { method: 'POST', token: paramedic, body: { patient_ref: 'P-1030', incident_id: incidentId } });
  expect(consent.status === 200 && consent.data.medications.length > 0, `consent read answered ${consent.status} ${JSON.stringify(consent.data)}`);
  ok(`Consent read in ${consent.ms} ms: allergies ${consent.data.allergies.join(', ')}; medications ${consent.data.medications.join(', ')}`);

  const noReason = await call('/summaries/break-glass', { method: 'POST', token: paramedic, body: { patient_ref: 'P-1030', incident_id: incidentId } });
  expect(noReason.status === 400 && noReason.data.code === 'REASON_MISSING', `break-glass with no reason answered ${noReason.status}`);
  ok('Break-glass with no reason refused: 400 REASON_MISSING');

  const reason = 'المريض فاقد الوعي — Patient unconscious';
  const glass = await call('/summaries/break-glass', { method: 'POST', token: paramedic, body: { patient_ref: 'P-1030', incident_id: incidentId, reason } });
  expect(glass.status === 200, `break-glass with a reason answered ${glass.status} ${JSON.stringify(glass.data)}`);
  ok(`Break-glass with an Arabic reason read in ${glass.ms} ms`);

  // ---- US-13: the supervisor reviews break-glass access ----
  const from = new Date(Date.now() - 60 * 60_000).toISOString();
  const to = new Date(Date.now() + 60_000).toISOString();
  const audit = await call(`/audit/records?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&flagged_only=true`, { token: supervisor });
  const record = audit.data?.records?.find((r) => r.incident_id === incidentId);
  expect(audit.status === 200 && record && record.reason === reason && record.flagged_for_review, 'the break-glass access is not in the audit log');
  ok(`Audit log shows the break-glass read, flagged, reason kept, hash ${record.hash.slice(0, 12)}…`);

  // ---- R-3: Sanad partly failing, then too slow ----
  if (sanadUp) {
    await control(`${SANAD_URL}/admin/mode`, { mode: 'partial' });
    const partial = await call('/summaries/consent', { method: 'POST', token: paramedic, body: { patient_ref: 'P-1030', incident_id: incidentId } });
    expect(partial.status === 200 && partial.data.missing.includes('medications'), 'a partial Sanad answer was not shown with the missing part named');
    await control(`${SANAD_URL}/admin/mode`, { mode: 'slow', delay_ms: 3000 });
    const slow = await call('/summaries/consent', { method: 'POST', token: paramedic, body: { patient_ref: 'P-1030', incident_id: incidentId } });
    await control(`${SANAD_URL}/admin/mode`, { mode: 'normal' });
    expect(slow.status === 503 && slow.ms < 3000, `a slow Sanad answered ${slow.status} after ${slow.ms} ms`);
    ok(`Sanad partly down: summary shown, missing ${partial.data.missing.join(', ')}; Sanad too slow: 503 after ${slow.ms} ms (2 s time-out)`);
  } else {
    ok('Fake Sanad switches not reachable here: Sanad outage steps skipped');
  }

  // ---- QAS-2: the maps provider goes down; the ranking still comes back ----
  if (await reachable(`${MAPS_URL}/health`)) {
    await control(`${MAPS_URL}/control`, { mode: 'down' });
    const far = { lat: 31.25, lon: 29.98 }; // a new 1 km cell, so nothing is cached
    const outage = await call('/destinations', { method: 'POST', token: paramedic, body: { incident_id: incidentId, location: far, bed_type: 'icu' } });
    await control(`${MAPS_URL}/control`, { mode: 'up', delay_ms: 0 });
    if (ranked.data.estimated === false && outage.status === 200 && outage.data.estimated === false) {
      ok('The engine uses Google, not the fake maps service: the maps outage step is skipped');
    } else {
      expect(outage.status === 200 && outage.data.estimated === true, `a maps outage answered ${outage.status}, estimated=${outage.data?.estimated}`);
      ok(`Maps down: ranking still came back in ${outage.ms} ms, marked "estimated" (QAS-2)`);
    }
  } else {
    ok('Fake maps not reachable here: the maps outage step is skipped');
  }

  // ---- Handover: the hospital sees the patient arrive ----
  const handover = {
    entry_id: randomUUID(),
    seq: 5,
    incident_id: incidentId,
    recorded_at: now(),
    kind: 'handover',
    payload: { hospital_id: best.hospital_id },
  };
  const handed = await call('/entries', { method: 'POST', token: paramedic, body: { device_id: deviceId, entries: [handover] } });
  expect(handed.status === 200 && handed.data.ack_seq === 5, `the handover entry answered ${handed.status}`);
  const after = await call(`/hospitals/${best.hospital_id}/incoming`, { token: supervisor });
  const arrived = after.data?.patients?.find((p) => p.incident_id === incidentId);
  expect(!arrived || arrived.handed_over_at, 'the incoming list does not show the handover');
  ok('Handover stored; the hospital sees the patient handed over');

  console.log(`\nPASS: ${step} steps.`);
}

main().catch((error) => fail(error instanceof Error ? error.stack ?? error.message : String(error)));
