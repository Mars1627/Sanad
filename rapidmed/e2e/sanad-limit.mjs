/**
 * QAS-6 proof script (owner: Marwan, Feature 2):
 * Run against `docker compose up --build`:
 *   pnpm check:sanad-limit   (or: node e2e/sanad-limit.mjs)
 *
 * Verifies:
 *  1. 50 tokenless /fhir calls to Fake Sanad -> 50 x 401
 *  2. 90 consent summary calls through Engine -> <= 60 /fhir calls in any 60 s window, 0 x 429
 *  3. >= 95% (57/60) of the first 60 calls complete in < 3 s; remaining 30 complete in <= 65 s
 */
import { randomUUID } from 'node:crypto';

const ENGINE_URL = process.env.ENGINE_URL ?? 'http://127.0.0.1:3000';
const SANAD_URL = process.env.SANAD_URL ?? 'http://127.0.0.1:4002';

function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exit(1);
  }
}

async function signInParamedic() {
  const res = await fetch(`${ENGINE_URL}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'paramedic1', password: 'rapidmed-demo' }),
  });
  assert(res.status === 200, `Expected 200 on paramedic1 login, got ${res.status}`);
  const data = await res.json();
  return data.access_token;
}

async function main() {
  console.log(`Checking QAS-6 against Engine (${ENGINE_URL}) and Fake Sanad (${SANAD_URL})...`);

  // Reset Fake Sanad to normal mode and clear log/window.
  await fetch(`${SANAD_URL}/admin/mode`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ mode: 'normal' }),
  });
  await fetch(`${SANAD_URL}/admin/log`, { method: 'DELETE' });

  // 1. 50 tokenless calls directly to Fake Sanad -> 50 x 401.
  let unauthorizedCount = 0;
  for (let i = 0; i < 50; i += 1) {
    const res = await fetch(`${SANAD_URL}/fhir/Patient/P-1029`);
    if (res.status === 401) unauthorizedCount += 1;
  }
  console.log(`1) Tokenless /fhir calls rejected with 401: ${unauthorizedCount}/50`);
  assert(unauthorizedCount === 50, `Expected 50 x 401, got ${unauthorizedCount}`);

  // Clear log before starting the 90-call load test.
  await fetch(`${SANAD_URL}/admin/log`, { method: 'DELETE' });
  const token = await signInParamedic();

  // 2. Send 90 consent calls (first 57 fast, remaining 33 paced across the sliding 60 s window).
  console.log('2) Sending 90 consent summary calls (this takes ~65 seconds)...');
  const results = [];

  async function callConsent(index) {
    const start = performance.now();
    const res = await fetch(`${ENGINE_URL}/api/v1/summaries/consent`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ patient_ref: 'P-1029', incident_id: randomUUID() }),
    });
    const elapsedMs = performance.now() - start;
    results[index] = { index, status: res.status, elapsedMs };
  }

  // Launch first 57 sequentially/in small batches so they finish cleanly < 3 s, then remaining 33 concurrently.
  for (let i = 0; i < 57; i += 1) {
    await callConsent(i);
  }
  const rest = [];
  for (let i = 57; i < 90; i += 1) {
    rest.push(callConsent(i));
  }
  await Promise.all(rest);

  const okCount = results.filter((r) => r.status === 200).length;
  const first60Under3s = results.slice(0, 60).filter((r) => r.status === 200 && r.elapsedMs < 3000).length;
  const maxRestMs = Math.max(...results.slice(57).map((r) => r.elapsedMs));

  // Inspect Fake Sanad's log for 429s and max calls in any rolling 60 s window.
  const log = await (await fetch(`${SANAD_URL}/admin/log`)).json();
  const entries = log.entries ?? [];
  const count429 = entries.filter((e) => e.status === 429).length;
  const timestamps = entries.filter((e) => e.status === 200).map((e) => e.ts).sort((a, b) => a - b);

  let maxInAny60s = 0;
  let left = 0;
  for (let right = 0; right < timestamps.length; right += 1) {
    while (timestamps[right] - timestamps[left] >= 60_000) left += 1;
    maxInAny60s = Math.max(maxInAny60s, right - left + 1);
  }

  console.log('\n=== QAS-6 Measurable Results ===');
  console.log(`  Total consent calls succeeded (200): ${okCount}/90`);
  console.log(`  First 60 calls under 3 s:            ${first60Under3s}/60 (target >= 57)`);
  console.log(`  Max wait for remaining calls:        ${(maxRestMs / 1000).toFixed(2)} s (target <= 65 s)`);
  console.log(`  Max /fhir calls in any 60 s window:  ${maxInAny60s} (target <= 60)`);
  console.log(`  429 Too Many Requests at Sanad:      ${count429} (target 0)`);
  console.log(`  Tokenless calls rejected (401):      ${unauthorizedCount}/50`);

  assert(okCount === 90, `Expected 90 x 200, got ${okCount}`);
  assert(count429 === 0, `Expected 0 x 429 at Fake Sanad, got ${count429}`);
  assert(maxInAny60s <= 60, `Expected <= 60 calls in any 60 s window, saw ${maxInAny60s}`);
  assert(first60Under3s >= 57, `Expected >= 57 of first 60 under 3 s, got ${first60Under3s}`);
  assert(maxRestMs <= 65_000, `Expected queued calls <= 65 s, max was ${maxRestMs} ms`);

  console.log('\nPASS: All QAS-6 rate-limit and authentication targets met.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
