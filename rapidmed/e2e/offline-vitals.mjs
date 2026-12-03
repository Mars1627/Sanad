// Feature 3 in real browsers (US-02, US-07, QAS-1): a paramedic records vital signs with
// and without a signal, the app is closed and opened again offline, and the hospital's
// portal shows every reading once the signal is back.
//
// Run it against a running stack:
//   docker compose up --build            (in another terminal)
//   pnpm exec playwright install chromium (once)
//   pnpm check:offline-vitals
//
// Settings: APP_URL (http://localhost:8080), PORTAL_URL (http://localhost:8081),
// SHOTS (folder for screenshots, default e2e/screenshots), HEADED=1 to watch it,
// PW_CHROMIUM_PATH to use a Chromium that is already installed.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const APP_URL = process.env.APP_URL ?? 'http://localhost:8080';
const PORTAL_URL = process.env.PORTAL_URL ?? 'http://localhost:8081';
const SHOTS = process.env.SHOTS ?? new URL('./screenshots/', import.meta.url).pathname;
const PASSWORD = 'rapidmed-demo';
mkdirSync(SHOTS, { recursive: true });

const started = Date.now();
const step = (text) => console.log(`✓ ${text}`);

const browser = await chromium.launch({
  headless: !process.env.HEADED,
  ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}),
});

try {
  // ---- The coordinator of Hospital 1 watches the incoming list ----
  const portalContext = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const portal = await portalContext.newPage();
  await portal.goto(PORTAL_URL);
  await signIn(portal, 'coordinator1');
  await portal.getByText('● Live').waitFor();
  step('Coordinator signed in; the live stream is open');

  // ---- A paramedic starts a case with a signal ----
  const tablet = await browser.newContext({
    viewport: { width: 820, height: 1180 },
    geolocation: { latitude: 31.2001, longitude: 29.9187 },
    permissions: ['geolocation'],
  });
  let app = await tablet.newPage();
  await app.goto(APP_URL);
  await signIn(app, 'paramedic1');
  await app.getByText('Start a new case').click();
  const incidentId = await app.locator('main[data-incident]').getAttribute('data-incident');
  await app.locator('.triage button', { hasText: 'Very urgent' }).click();
  await recordVitals(app, { heart_rate: 118, systolic_bp: 95, diastolic_bp: 60, resp_rate: 22, spo2: 93 });
  step(`Case ${incidentId.slice(0, 8)} opened with triage 2 and one reading`);

  await app.getByText('Find hospitals').click();
  // Exact name: "Hospital 11" is also among the top three from downtown.
  await app.locator('.option').filter({ has: app.getByText('Hospital 1', { exact: true }) }).getByRole('button', { name: 'Hold a bed' }).click();
  await app.getByText('Bed held at Hospital 1').waitFor();
  const card = portal.locator(`.patient[data-incident="${incidentId}"]`);
  await card.getByText('Triage 2').waitFor({ timeout: 10_000 });
  await app.getByText('All sent').waitFor({ timeout: 10_000 });
  step('Bed held at Hospital 1; the patient appeared on the portal by itself');
  await portal.screenshot({ path: `${SHOTS}/portal-incoming.png` });

  // ---- No signal: readings are saved on the tablet only ----
  await tablet.setOffline(true);
  await recordVitals(app, { heart_rate: 124, systolic_bp: 90, diastolic_bp: 58, resp_rate: 24, spo2: 91 });
  await app.locator('input[aria-label^="Heart rate"]').fill('240');
  await app.getByText('Save reading').click();
  await app.getByText('Check these values').waitFor();
  await app.screenshot({ path: `${SHOTS}/app-unusual-value.png` });
  await app.getByText('Fix them').click();
  await recordVitals(app, { heart_rate: 128, spo2: 90 });
  await app.getByText('2 entries saved here, waiting for a signal').waitFor();
  await app.screenshot({ path: `${SHOTS}/app-offline.png`, fullPage: true });
  step('No signal: 2 readings saved on the tablet, waiting');

  // ---- The app is closed, then opened again with no signal ----
  await app.close();
  app = await tablet.newPage();
  await app.goto(APP_URL); // served by the service worker
  await app.getByText('No signal').waitFor();
  await signIn(app, 'paramedic1');
  await app.getByText('2 entries saved here, waiting for a signal').waitFor();
  step('App closed and opened again offline; unlocked with the password; both readings still waiting');
  if ((await card.locator('table.history tbody tr').count()) !== 0) throw new Error('The portal shows readings that were never sent');

  // ---- Signal back: everything goes, and the portal updates by itself ----
  const reconnected = Date.now();
  await tablet.setOffline(false);
  await app.getByText('All sent').waitFor({ timeout: 30_000 });
  const sentAfter = Date.now() - reconnected;
  await card.locator('table.history tbody tr').nth(2).waitFor({ timeout: 30_000 });
  const shownAfter = Date.now() - reconnected;
  const heartRates = await card.locator('table.history tbody tr td:nth-child(2)').allTextContents();
  if (heartRates.join(',') !== '128,124,118') throw new Error(`Portal readings are ${heartRates.join(',')}, expected 128,124,118`);
  step(`Signal back: all sent after ${sentAfter} ms; the portal showed all 3 readings after ${shownAfter} ms (QAS-1 allows 30 s)`);
  await portal.screenshot({ path: `${SHOTS}/portal-after-reconnect.png` });

  console.log(`\nPassed in ${((Date.now() - started) / 1000).toFixed(1)} s. Screenshots: ${SHOTS}`);
} catch (error) {
  console.error(`\n✗ Failed: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
} finally {
  await browser.close();
}

async function signIn(page, username) {
  await page.locator('input[autocomplete=username]').fill(username);
  await page.locator('input[type=password]').fill(PASSWORD);
  await page.locator('button.primary').click();
  await page.locator('input[type=password]').waitFor({ state: 'detached', timeout: 15_000 });
}

async function recordVitals(page, values) {
  const labels = { heart_rate: 'Heart rate', systolic_bp: 'Systolic BP', diastolic_bp: 'Diastolic BP', resp_rate: 'Breathing rate', spo2: 'SpO' };
  for (const [field, value] of Object.entries(values)) await page.locator(`input[aria-label^="${labels[field]}"]`).fill(String(value));
  const rows = await page.locator('table.readings tbody tr').count();
  await page.getByText('Save reading').click();
  await page.locator('table.readings tbody tr').nth(rows).waitFor();
}
