'use strict';
/**
 * RapidMed.exe: starts the whole RapidMed prototype on one Windows computer, without Docker.
 *
 * It is a Node.js single executable (node.exe with this file inside). Next to it:
 *   app/engine/        the engine (NestJS), built, with its packages
 *   app/fake-sanad/    fake Sanad (FHIR, ML-DSA-65 sign-in)        app/fake-maps/  fake maps
 *   app/web/           the paramedic app and the portal (built)    pgsql/          PostgreSQL 17
 *
 * What it does, in order: reads the settings, asks once for a Google Maps key (optional),
 * starts PostgreSQL on 127.0.0.1, fake Sanad, the fake maps (only without a Google key) and the
 * engine, serves both web apps (in place of Caddy) on localhost:8080 and :8081, and opens them.
 * Ctrl+C or closing the window stops everything. Data, keys and logs stay in
 * %LOCALAPPDATA%\RapidMed (RAPIDMED_DATA_DIR, in the environment or rapidmed.env, changes it).
 *
 * The same file runs each part: `RapidMed.exe --part engine|sanad|maps` (used by itself).
 * Only Node.js built-ins are used here, plus the engine's `pg` package for one query.
 */
const childProcess = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const { createRequire } = require('node:module');
const { pathToFileURL } = require('node:url');

const IS_WINDOWS = process.platform === 'win32';
const HOME = path.dirname(process.execPath);
const APP = path.join(HOME, 'app');
const PGSQL = path.join(HOME, 'pgsql');
const FOLDER_SETTINGS = path.join(HOME, 'rapidmed.env');
const DATA =
  process.env.RAPIDMED_DATA_DIR ||
  readEnvFile(FOLDER_SETTINGS).RAPIDMED_DATA_DIR ||
  (IS_WINDOWS
    ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'RapidMed')
    : path.join(os.homedir(), '.rapidmed'));
const LOGS = path.join(DATA, 'logs');
const KEYS = path.join(DATA, 'keys');
const PGDATA = path.join(DATA, 'pgdata');
const USER_SETTINGS = path.join(DATA, 'rapidmed.env');

const GOOGLE_ROUTES = 'https://routes.googleapis.com';
const DOWNTOWN = { lat: 31.2001, lon: 29.9187 }; // the app's demo point in Alexandria
const HOSPITAL_1 = { lat: 31.2135, lon: 29.9443 };
const DLL_NOT_FOUND = 3221225781; // 0xC0000135: Windows could not find a DLL

const PARTS = {
  engine: path.join(APP, 'engine', 'dist', 'main.js'),
  sanad: path.join(APP, 'fake-sanad', 'server.mjs'),
  maps: path.join(APP, 'fake-maps', 'server.mjs'),
};

const args = process.argv.slice(2);

// ---------------------------------------------------------------- one part, in its own process

function runPart(name) {
  const entry = PARTS[name];
  if (!entry) {
    console.error(`Unknown part "${name}"`);
    process.exit(2);
  }
  process.chdir(path.dirname(entry));
  // If the launcher is gone (closed or crashed), this part stops too, so no port stays taken.
  const launcher = process.ppid;
  setInterval(() => {
    try {
      process.kill(launcher, 0);
    } catch {
      process.exit(0);
    }
  }, 2000).unref();
  import(pathToFileURL(entry).href).catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

// ---------------------------------------------------------------- the launcher

const children = new Map();
const webServers = [];
let stopping = false;

async function main() {
  process.title = 'RapidMed';
  banner();
  for (const dir of [DATA, LOGS, KEYS]) fs.mkdirSync(dir, { recursive: true });
  for (const part of Object.values(PARTS)) {
    if (!fs.existsSync(part)) throw new Error(`${part} is missing. Unzip the whole RapidMed folder and start RapidMed.exe from it.`);
  }

  const settings = await loadSettings();
  const ports = {
    app: toPort(settings.APP_PORT, 8080),
    portal: toPort(settings.PORTAL_PORT, 8081),
    engine: toPort(settings.ENGINE_PORT, 3000),
    sanad: toPort(settings.SANAD_PORT, 4002),
    maps: toPort(settings.MAPS_PORT, 4001),
    db: toPort(settings.DB_PORT, 55432),
  };
  const google = Boolean(settings.ROUTES_API_KEY);

  const needed = [ports.app, ports.portal, ports.engine, ports.sanad, ...(google ? [] : [ports.maps])];
  for (const port of needed) {
    if (!(await portFree(port))) {
      throw new Error(
        `Port ${port} is already in use. Close the program that uses it (another RapidMed, or Docker ` +
          `with "docker compose up"), or choose other ports in ${FOLDER_SETTINGS}.`,
      );
    }
  }

  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(signal, () => void stopAll(0));

  step('Starting the database (PostgreSQL 17)');
  const firstStart = await startDatabase(ports.db);

  const secret = readOrCreate(path.join(DATA, 'jwt-secret.txt'), () => crypto.randomBytes(32).toString('base64'));
  const base = { ...process.env, NODE_ENV: 'production', HOST: '127.0.0.1' };
  const sanadUrl = `http://127.0.0.1:${ports.sanad}`;
  const jwksFile = path.join(KEYS, 'sanad-client.jwks.json');

  step('Starting fake Sanad (patient histories, made up)');
  startPart('sanad', {
    ...base,
    PORT: String(ports.sanad),
    CLIENT_ID: 'rapidmed-engine',
    TOKEN_URL: `${sanadUrl}/oauth/token`,
    REGISTERED_KEYS_FILE: jwksFile,
    RATE_LIMIT: settings.SANAD_RATE_LIMIT || '60',
  });
  if (!google) {
    step('Starting the fake maps service (no Google key set)');
    startPart('maps', { ...base, PORT: String(ports.maps) });
  }
  if (!(await waitFor(`${sanadUrl}/health`, 30_000))) throw partFailed('sanad');
  if (!google && !(await waitFor(`http://127.0.0.1:${ports.maps}/health`, 30_000))) throw partFailed('maps');

  step(firstStart ? 'Starting the engine (the first start sets up the database: about 20 s)' : 'Starting the engine');
  const engineEnv = {
    ...base,
    PORT: String(ports.engine),
    DATABASE_URL: `postgres://rapidmed@127.0.0.1:${ports.db}/rapidmed`,
    JWT_SECRET: secret,
    SEED_DEMO_ACCOUNTS: 'true',
    ROUTES_BASE_URL: google ? settings.ROUTES_BASE_URL || GOOGLE_ROUTES : `http://127.0.0.1:${ports.maps}`,
    ROUTES_API_KEY: google ? settings.ROUTES_API_KEY : '',
    ROUTES_METHOD: google ? settings.ROUTES_METHOD || 'routes' : 'matrix',
    SANAD_BASE_URL: sanadUrl,
    SANAD_CLIENT_ID: 'rapidmed-engine',
    SANAD_CLIENT_KEY_FILE: path.join(KEYS, 'sanad-client-key.json'),
    SANAD_CLIENT_JWKS_FILE: jwksFile,
  };
  for (const key of ['SANAD_RATE_LIMIT', 'SANAD_BREAK_GLASS_SLOTS', 'ROUTES_MONTHLY_ELEMENTS', 'ROUTES_TIMEOUT_MS']) {
    if (settings[key]) engineEnv[key] = settings[key];
  }
  startPart('engine', engineEnv, { restart: true });
  if (!(await waitFor(`http://127.0.0.1:${ports.engine}/api/v1/health`, 120_000))) throw partFailed('engine');

  step('Serving the paramedic app and the hospital portal');
  await serveWeb(path.join(APP, 'web', 'paramedic-app'), ports.app, ports.engine);
  await serveWeb(path.join(APP, 'web', 'portal'), ports.portal, ports.engine);

  let mapsLine = 'fake maps service (made-up travel times)';
  if (google) {
    const check = await checkGoogleKey(settings.ROUTES_API_KEY, engineEnv.ROUTES_METHOD, engineEnv.ROUTES_BASE_URL);
    mapsLine = check.ok
      ? `Google Routes API, live traffic (downtown to Hospital 1: ${Math.round(check.seconds / 60)} min now)`
      : check.quotaSpent
        ? `Google Routes API: the key is valid, but ${QUOTA_SPENT}`
        : `Google Routes API is NOT answering: ${check.message}. Travel times will be marked "estimate".`;
  }

  const appUrl = `http://localhost:${ports.app}`;
  const portalUrl = `http://localhost:${ports.portal}`;
  console.log(`
  RapidMed is running.

    Paramedic app   ${appUrl}      sign in as paramedic1, paramedic2 or paramedic3
    Hospital portal ${portalUrl}      sign in as coordinator1 to coordinator4, or supervisor1
    Password for every demo account: rapidmed-demo

    Maps:  ${mapsLine}
    Data and logs: ${DATA}

  Keep this window open while you use RapidMed. Press Ctrl+C here (or close the window) to stop.
`);
  if (!args.includes('--no-browser') && !process.env.RAPIDMED_NO_BROWSER) {
    openBrowser(appUrl);
    openBrowser(portalUrl);
  }
}

function banner() {
  console.log(`
  RapidMed prototype (CSE4203 Milestone 3)
  Ambulance crews choose a hospital, hold a bed and send vital signs ahead, even offline.
  All patient data here is made up.
`);
}

function step(message) {
  console.log(`  - ${message}...`);
}

// ---------------------------------------------------------------- settings and the Google key

function readEnvFile(file) {
  const values = {};
  if (!fs.existsSync(file)) return values;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    let value = line.slice(eq + 1).trim();
    if (/^(["']).*\1$/.test(value)) value = value.slice(1, -1);
    values[line.slice(0, eq).trim()] = value;
  }
  return values;
}

/** The per-user file (the key typed at the first start), then rapidmed.env next to the exe, then the environment. */
async function loadSettings() {
  const fromEnvironment = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (/^(ROUTES_|SANAD_RATE|SANAD_BREAK|APP_PORT|PORTAL_PORT|ENGINE_PORT|SANAD_PORT|MAPS_PORT|DB_PORT|MAPS$)/.test(key)) fromEnvironment[key] = value;
  }
  let settings = { ...readEnvFile(USER_SETTINGS), ...readEnvFile(FOLDER_SETTINGS), ...fromEnvironment };
  if (args.includes('--change-key') || (!settings.ROUTES_API_KEY && settings.MAPS !== 'fake' && process.stdin.isTTY)) {
    const chosen = await askForKey();
    const kept = readEnvFile(USER_SETTINGS);
    delete kept.ROUTES_API_KEY;
    delete kept.MAPS;
    if (chosen) Object.assign(kept, { ROUTES_API_KEY: chosen, ROUTES_METHOD: kept.ROUTES_METHOD || 'routes' });
    else kept.MAPS = 'fake';
    writeEnvFile(USER_SETTINGS, kept);
    settings = { ...kept, ...readEnvFile(FOLDER_SETTINGS), ...fromEnvironment };
    if (!chosen) delete settings.ROUTES_API_KEY;
  }
  if (settings.MAPS === 'fake' && !readEnvFile(FOLDER_SETTINGS).ROUTES_API_KEY && !fromEnvironment.ROUTES_API_KEY) {
    delete settings.ROUTES_API_KEY;
  }
  return settings;
}

function writeEnvFile(file, values) {
  const lines = [
    '# RapidMed settings for this Windows user (written by RapidMed.exe). Keep this file private:',
    '# it can hold your Google Maps key. Delete it, or start "RapidMed.exe --change-key", to choose again.',
    ...Object.entries(values).map(([key, value]) => `${key}=${value}`),
  ];
  fs.writeFileSync(file, `${lines.join(os.EOL)}${os.EOL}`, { mode: 0o600 });
}

async function askForKey() {
  console.log(`  Google maps (optional)
  RapidMed can ask Google for real driving times with live traffic. Paste a Google Maps API key
  that can use the Routes API, or just press Enter to use the built-in fake maps.
  The key stays on this computer only, in ${USER_SETTINGS}
`);
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = (question) => new Promise((resolve) => rl.question(question, (answer) => resolve(answer.trim())));
  try {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      let key = await ask('  Google Maps key (Enter for fake maps): ');
      if (!key) return null;
      if (/^Alza/.test(key)) {
        key = `AI${key.slice(2)}`;
        console.log('  (Google keys start with "AIza", a capital i; using that.)');
      }
      process.stdout.write('  Checking the key with Google... ');
      const check = await checkGoogleKey(key, 'routes', GOOGLE_ROUTES);
      if (check.ok) {
        console.log(`it works: downtown to Hospital 1 takes ${Math.round(check.seconds / 60)} min right now.\n`);
        return key;
      }
      if (check.quotaSpent) {
        console.log(`the key is valid, but ${QUOTA_SPENT}\n`);
        return key;
      }
      console.log(`it does not work: ${check.message}`);
    }
    console.log('  Using the fake maps. Start "RapidMed.exe --change-key" to try another key.\n');
    return null;
  } finally {
    rl.close();
  }
}

const QUOTA_SPENT =
  'Google says its quota is used up for now (see "Quotas" for the Routes API in the Google Cloud console). ' +
  'Travel times are marked "estimate" until Google resets the quota; daily quotas reset at midnight Pacific time.';

/** One computeRoutes (or route matrix) call from the demo point to Hospital 1. */
async function checkGoogleKey(key, method, baseUrl) {
  const waypoint = (p) => ({ location: { latLng: { latitude: p.lat, longitude: p.lon } } });
  const matrix = method === 'matrix';
  try {
    const res = await fetch(`${baseUrl.replace(/\/$/, '')}${matrix ? '/distanceMatrix/v2:computeRouteMatrix' : '/directions/v2:computeRoutes'}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': key,
        'x-goog-fieldmask': matrix ? 'status,condition,duration' : 'routes.duration',
      },
      body: JSON.stringify(
        matrix
          ? { origins: [{ waypoint: waypoint(DOWNTOWN) }], destinations: [{ waypoint: waypoint(HOSPITAL_1) }], travelMode: 'DRIVE', routingPreference: 'TRAFFIC_AWARE' }
          : { origin: waypoint(DOWNTOWN), destination: waypoint(HOSPITAL_1), travelMode: 'DRIVE', routingPreference: 'TRAFFIC_AWARE' },
      ),
      signal: AbortSignal.timeout(8000),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      const error = Array.isArray(body) ? body[0]?.error : body?.error;
      const reason = error?.details?.find((d) => d.reason)?.reason;
      // 429: Google accepted the key and counted the call against the key's project, which is
      // over one of its quotas (for example a daily cap on route requests). The key itself works.
      if (res.status === 429) return { ok: false, quotaSpent: true, message: error?.message ?? 'quota exceeded' };
      const hint =
        reason === 'API_KEY_INVALID'
          ? 'Google says the key is not valid (check it was copied whole)'
          : res.status === 403
            ? 'the key cannot use the Routes API (enable "Routes API" for it in the Google Cloud console)'
            : `Google answered ${res.status} ${error?.message ?? ''}`.trim();
      return { ok: false, message: hint };
    }
    const duration = matrix ? (Array.isArray(body) ? body[0]?.duration : null) : body?.routes?.[0]?.duration;
    const seconds = typeof duration === 'string' ? Number.parseFloat(duration) : Number.NaN;
    return Number.isFinite(seconds) ? { ok: true, seconds } : { ok: false, message: 'Google found no route' };
  } catch (error) {
    return { ok: false, message: `no answer from Google (${error instanceof Error ? error.message : error}); is this computer online?` };
  }
}

// ---------------------------------------------------------------- PostgreSQL

function pgProgram(name) {
  return path.join(PGSQL, 'bin', IS_WINDOWS ? `${name}.exe` : name);
}

/**
 * Runs one PostgreSQL program and waits for it. Its output goes to logs/pgsql-tools.log, not to
 * pipes: on Windows the server started by pg_ctl would inherit a pipe and keep this call waiting.
 */
function runPg(name, pgArgs, what) {
  const toolsLog = path.join(LOGS, 'pgsql-tools.log');
  const out = fs.openSync(toolsLog, 'a');
  fs.writeSync(out, `\n---- ${new Date().toISOString()} ${name} ${pgArgs[0]} ----\n`);
  let result;
  try {
    result = childProcess.spawnSync(pgProgram(name), pgArgs, { stdio: ['ignore', out, out], windowsHide: true });
  } finally {
    fs.closeSync(out);
  }
  if (result.error) throw new Error(`Could not run ${name}: ${result.error.message}`);
  if (result.status === DLL_NOT_FOUND) {
    throw new Error(
      'PostgreSQL needs the Microsoft Visual C++ Redistributable (x64), which this PC does not have. ' +
        'Install it from https://aka.ms/vs/17/release/vc_redist.x64.exe and start RapidMed.exe again.',
    );
  }
  if (result.status !== 0 && what) {
    throw new Error(`${what} failed (exit ${result.status}). From ${toolsLog}:\n  ${tail(toolsLog, 6)}`);
  }
  return result;
}

/** Starts PostgreSQL (creating its files the first time); true when the database is new. */
async function startDatabase(port) {
  const created = !fs.existsSync(path.join(PGDATA, 'PG_VERSION'));
  if (created) {
    console.log('    first start: creating the database files (about 10 s)');
    runPg('initdb', ['-D', PGDATA, '-U', 'rapidmed', '-A', 'trust', '-E', 'UTF8', '--no-locale'], 'Creating the database');
  }
  const status = runPg('pg_ctl', ['status', '-D', PGDATA]);
  ownDatabase = true; // started below, or left running by an earlier start: stopped when RapidMed stops
  if (status.status !== 0) {
    if (!(await portFree(port))) {
      throw new Error(`Port ${port} for RapidMed's database is in use. Set DB_PORT to a free port in ${FOLDER_SETTINGS}.`);
    }
    const log = path.join(LOGS, 'postgres.log');
    try {
      runPg('pg_ctl', ['start', '-D', PGDATA, '-w', '-t', '60', '-l', log, '-o', `-p ${port} -h 127.0.0.1`], 'Starting PostgreSQL');
    } catch (error) {
      throw new Error(`${error.message}\n  PostgreSQL's log: ${log}\n  ${tail(log, 8)}`);
    }
  }
  const pg = createRequire(path.join(APP, 'engine', 'package.json'))('pg');
  const client = new pg.Client({ host: '127.0.0.1', port, user: 'rapidmed', database: 'postgres' });
  await client.connect();
  try {
    const exists = await client.query("SELECT 1 FROM pg_database WHERE datname = 'rapidmed'");
    if (exists.rowCount === 0) await client.query('CREATE DATABASE rapidmed');
  } finally {
    await client.end();
  }
  return created;
}

let ownDatabase = false;

function stopDatabase() {
  if (!ownDatabase) return; // a second RapidMed that could not start must not stop the first one's database
  childProcess.spawnSync(pgProgram('pg_ctl'), ['stop', '-D', PGDATA, '-m', 'fast', '-w', '-t', '20'], {
    stdio: 'ignore',
    windowsHide: true,
  });
}

// ---------------------------------------------------------------- the parts

const restarts = new Map();

function startPart(name, env, options = {}) {
  const logFile = path.join(LOGS, `${name}.log`);
  const log = fs.openSync(logFile, 'a');
  fs.writeSync(log, `\n---- ${new Date().toISOString()} start ----\n`);
  const child = childProcess.spawn(process.execPath, ['--part', name], { env, stdio: ['ignore', log, log], windowsHide: true });
  fs.closeSync(log);
  children.set(name, child);
  child.on('exit', (code) => {
    if (stopping) return;
    console.log(`\n  ! ${capital(label(name))} stopped (exit ${code}). Its log: ${logFile}\n  ${tail(logFile, 6)}`);
    if (!options.restart) return;
    const count = (restarts.get(name) ?? 0) + 1;
    restarts.set(name, count);
    // Restarted whenever it stops, as Compose's "restart: unless-stopped" does (SAD Section 3.4, R-1).
    if (count <= 5) {
      console.log(`  - Restarting ${label(name)} (${count} of 5)...`);
      setTimeout(() => startPart(name, env, options), 2000);
    }
  });
}

function label(name) {
  return { engine: 'the engine', sanad: 'fake Sanad', maps: 'the fake maps service' }[name] ?? name;
}

function capital(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function partFailed(name) {
  return new Error(`${capital(label(name))} did not start. Its log: ${path.join(LOGS, `${name}.log`)}\n  ${tail(path.join(LOGS, `${name}.log`), 10)}`);
}

async function stopAll(code) {
  if (stopping) return;
  stopping = true;
  console.log('\n  Stopping RapidMed...');
  for (const server of webServers) server.close();
  for (const child of children.values()) child.kill();
  stopDatabase();
  console.log('  Stopped. Your data stays for the next start.');
  process.exit(code);
}

// ---------------------------------------------------------------- the web apps, in place of Caddy

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

/** Serves one built web app, and passes /api and /events to the engine (as the Caddyfile does). */
async function serveWeb(root, port, enginePort) {
  const handler = (req, res) => {
    const url = req.url || '/';
    if (url.startsWith('/api/') || url === '/api' || url.startsWith('/events')) return proxy(req, res, enginePort);
    return serveFile(root, url, res, req.method === 'HEAD');
  };
  const listen = (host) =>
    new Promise((resolve, reject) => {
      const server = http.createServer(handler);
      server.once('error', reject);
      server.listen(port, host, () => {
        webServers.push(server);
        resolve();
      });
    });
  await listen('127.0.0.1');
  // Browsers may try localhost as ::1 first; answer there too when this PC has IPv6.
  await listen('::1').catch(() => undefined);
}

function proxy(req, res, enginePort) {
  const upstream = http.request(
    { host: '127.0.0.1', port: enginePort, method: req.method, path: req.url, headers: req.headers },
    (answer) => {
      res.writeHead(answer.statusCode || 502, answer.headers);
      // Server-Sent Events go out as they come (Caddy's flush_interval -1).
      res.flushHeaders();
      answer.pipe(res);
    },
  );
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/problem+json' });
    res.end(JSON.stringify({ status: 502, code: 'ENGINE_UNAVAILABLE', title: 'The RapidMed engine is not answering' }));
  });
  res.on('close', () => upstream.destroy());
  req.pipe(upstream);
}

function serveFile(root, url, res, headOnly) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(url, 'http://localhost').pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  let file = path.normalize(path.join(root, pathname));
  if (!file.startsWith(root)) {
    res.writeHead(403).end();
    return;
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html'); // try_files {path} /index.html
  const ext = path.extname(file).toLowerCase();
  const headers = { 'content-type': TYPES[ext] || 'application/octet-stream', 'x-content-type-options': 'nosniff' };
  // The service worker and the page must never be cached, so updates reach the tablets.
  if (pathname === '/sw.js' || ext === '.html') headers['cache-control'] = 'no-cache';
  res.writeHead(200, headers);
  if (headOnly) {
    res.end();
    return;
  }
  fs.createReadStream(file).pipe(res);
}

// ---------------------------------------------------------------- small helpers

function toPort(value, fallback) {
  const port = Number.parseInt(value ?? '', 10);
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : fallback;
}

function portFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => server.close(() => resolve(true)));
    server.listen(port, '127.0.0.1');
  });
}

async function waitFor(url, timeoutMs) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (res.ok) return true;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return false;
}

function readOrCreate(file, make) {
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const value = make();
  fs.writeFileSync(file, value, { mode: 0o600 });
  return value;
}

function tail(file, lines) {
  try {
    return fs.readFileSync(file, 'utf8').trimEnd().split(/\r?\n/).slice(-lines).join('\n  ');
  } catch {
    return '(no log yet)';
  }
}

function openBrowser(url) {
  const command = IS_WINDOWS ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  try {
    const child = childProcess.spawn(command, [url], { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => undefined);
    child.unref();
  } catch {
    // no browser to open: the addresses are printed above
  }
}

function fatal(message) {
  console.error(`\n  RapidMed could not start:\n  ${message}\n`);
  for (const child of children.values()) child.kill();
  stopping = true;
  if (process.stdin.isTTY && IS_WINDOWS) {
    // A double-clicked window would close at once; keep it open so the message can be read.
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question('  Press Enter to close this window.', () => {
      rl.close();
      stopDatabase();
      process.exit(1);
    });
    return;
  }
  stopDatabase();
  process.exit(1);
}

// ---------------------------------------------------------------- start (after every definition above)

if (args[0] === '--part') {
  runPart(args[1]);
} else {
  main().catch((error) => fatal(error instanceof Error ? error.message : String(error)));
}
