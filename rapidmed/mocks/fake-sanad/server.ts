/**
 * Fake Sanad: a stand-in for Sanad PHDMS, which speaks HL7 FHIR R4 (SAD Table 12, I6).
 * Owner: Marwan (FHIR reads, limits, switches); sign-in: Omar. See README.md for details.
 *
 * Run: node server.ts   (Node 24.7+ for the ML-DSA sign-in; it runs TypeScript directly)
 * All patients here are made up (C4: synthetic data only).
 *
 * Settings: PORT (0 picks a free one and prints it), CLIENT_ID (RapidMed's client_id),
 * TOKEN_URL (this token URL as RapidMed sees it), REGISTERED_KEYS_FILE (RapidMed's public
 * keys, a JWK Set; by default the one `pnpm dev:engine` writes in apps/engine/.keys/),
 * RATE_LIMIT (default 60 /fhir calls per 60 s), and TLS_CERT_FILE with TLS_KEY_FILE to
 * answer over TLS 1.3 with the hybrid ML-KEM key exchange only, as Sanad does.
 */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { type IncomingMessage, type ServerResponse, createServer } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { checkClientAssertion, readRegisteredKeys } from './client-auth.ts';
import { PATIENTS, type SyntheticPatient } from './patients.ts';

const port = Number(process.env.PORT ?? 4002);
const clientId = process.env.CLIENT_ID ?? 'rapidmed-engine';
// Without a setting, the public key the engine writes when it runs on this computer (pnpm dev:engine).
const keysFile =
  process.env.REGISTERED_KEYS_FILE ?? fileURLToPath(new URL('../../apps/engine/.keys/sanad-client.jwks.json', import.meta.url));
const tls = process.env.TLS_CERT_FILE && process.env.TLS_KEY_FILE
  ? { cert: readFileSync(process.env.TLS_CERT_FILE), key: readFileSync(process.env.TLS_KEY_FILE) }
  : null;
let tokenUrl = process.env.TOKEN_URL ?? '';

const rateLimit = Number(process.env.RATE_LIMIT ?? 60);
const rateWindowMs = 60_000;

/** What a module may be given: read-only access to the parts of a summary. */
const ALLOWED_SCOPES = ['system/Patient.rs', 'system/AllergyIntolerance.rs', 'system/Condition.rs', 'system/MedicationStatement.rs'];
/** SMART Backend Services: an access token lives at most five minutes. */
const TOKEN_LIFETIME_S = 300;

type AdminMode = 'normal' | 'slow' | 'refuse' | 'down' | 'partial';
const VALID_MODES: readonly AdminMode[] = ['normal', 'slow', 'refuse', 'down', 'partial'];

interface LogEntry {
  at: string;
  ts: number;
  method: string;
  path: string;
  status: number;
  acting_user: string | null;
  purpose_of_use: string | null;
  access_basis: string | null;
  access_reason: string | null;
  mode: AdminMode;
}

const tokens = new Map<string, { expiresAt: number; scope: string }>();
const seenJti = new Map<string, number>();

let currentMode: AdminMode = 'normal';
let slowDelayMs = 3000;
const fhirTimestamps: number[] = [];
const requestLog: LogEntry[] = [];

function send(
  res: ServerResponse,
  status: number,
  body: unknown,
  type = 'application/fhir+json',
  extraHeaders: Record<string, string> = {},
): void {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...extraHeaders });
  res.end(JSON.stringify(body));
}

function outcome(code: string, diagnostics: string): unknown {
  return { resourceType: 'OperationOutcome', issue: [{ severity: 'error', code, diagnostics }] };
}

function headerOf(req: IncomingMessage, name: string): string | null {
  const raw = req.headers[name.toLowerCase()];
  if (typeof raw === 'string') return raw.trim() || null;
  if (Array.isArray(raw) && raw[0]) return raw[0].trim() || null;
  return null;
}

/** RapidMed sends X-Access-Reason percent-encoded (UTF-8), so any language fits in a header. */
function decodeReason(raw: string | null): string | null {
  if (raw === null) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function recordLog(req: IncomingMessage, pathname: string, status: number): void {
  const ts = Date.now();
  requestLog.push({
    at: new Date(ts).toISOString(),
    ts,
    method: req.method ?? 'GET',
    path: pathname,
    status,
    acting_user: headerOf(req, 'x-acting-user'),
    purpose_of_use: headerOf(req, 'x-purpose-of-use'),
    access_basis: headerOf(req, 'x-access-basis'),
    access_reason: decodeReason(headerOf(req, 'x-access-reason')),
    mode: currentMode,
  });
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** POST /oauth/token: client credentials with an ML-DSA-65 client assertion (private_key_jwt). */
async function issueToken(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const form = new URLSearchParams(await readBody(req));
  const oauthError = (status: number, error: string, description: string) =>
    send(res, status, { error, error_description: description }, 'application/json');

  if (form.get('grant_type') !== 'client_credentials') return oauthError(400, 'unsupported_grant_type', 'Use client_credentials.');
  if (form.get('client_assertion_type') !== 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer' || !form.get('client_assertion')) {
    return oauthError(400, 'invalid_request', 'Send a client_assertion of type jwt-bearer (private_key_jwt).');
  }
  const keys = await readRegisteredKeys(keysFile);
  const check = await checkClientAssertion(form.get('client_assertion')!, {
    clientId,
    tokenUrl,
    keys,
    seen: seenJti,
    now: Math.floor(Date.now() / 1000),
  });
  if (!check.ok) return oauthError(401, 'invalid_client', check.reason);

  const asked = (form.get('scope') ?? ALLOWED_SCOPES.join(' ')).split(' ').filter(Boolean);
  if (asked.some((scope) => !ALLOWED_SCOPES.includes(scope))) return oauthError(400, 'invalid_scope', `Allowed: ${ALLOWED_SCOPES.join(' ')}`);

  const now = Date.now();
  for (const [token, entry] of tokens) if (entry.expiresAt < now) tokens.delete(token);
  // An opaque token: RapidMed never looks inside it.
  const token = randomBytes(32).toString('base64url');
  tokens.set(token, { expiresAt: now + TOKEN_LIFETIME_S * 1000, scope: asked.join(' ') });
  send(res, 200, { access_token: token, token_type: 'bearer', expires_in: TOKEN_LIFETIME_S, scope: asked.join(' ') }, 'application/json');
}

/** Every FHIR read needs a token this server gave and that has not run out. */
function hasValidToken(req: IncomingMessage): boolean {
  const match = /^Bearer (.+)$/i.exec(req.headers.authorization ?? '');
  const entry = match ? tokens.get(match[1]!) : undefined;
  return entry !== undefined && entry.expiresAt > Date.now();
}

function searchBundle(resources: unknown[]): unknown {
  return {
    resourceType: 'Bundle',
    type: 'searchset',
    total: resources.length,
    entry: resources.map((resource) => ({ resource })),
  };
}

function patientResource(p: SyntheticPatient): unknown {
  const parts = p.name.split(' ');
  return {
    resourceType: 'Patient',
    id: p.id,
    name: [{ text: p.name, given: [parts[0] ?? p.name], family: parts.slice(1).join(' ') || undefined }],
    gender: p.gender,
    birthDate: p.birthDate,
  };
}

interface FhirResult {
  status: number;
  statusText: string;
  resource: unknown;
}

/** Resolves one FHIR GET path (used both by direct GET /fhir/... and inside POST /fhir batch). */
function resolveFhirGet(rawPath: string): FhirResult {
  const normalized = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
  const withPrefix = normalized.startsWith('/fhir/') ? normalized : `/fhir${normalized}`;
  const parsed = new URL(withPrefix, 'http://fake-sanad');

  const patientMatch = /^\/fhir\/Patient\/([^/]+)$/.exec(parsed.pathname);
  if (patientMatch) {
    const id = decodeURIComponent(patientMatch[1]!);
    const patient = PATIENTS[id];
    if (!patient) {
      return { status: 404, statusText: '404 Not Found', resource: outcome('not-found', `Patient ${id} not found.`) };
    }
    return { status: 200, statusText: '200 OK', resource: patientResource(patient) };
  }

  if (parsed.pathname === '/fhir/AllergyIntolerance') {
    const id = parsed.searchParams.get('patient') ?? '';
    const allergies = PATIENTS[id]?.allergies ?? [];
    const resources = allergies.map((text) => ({
      resourceType: 'AllergyIntolerance',
      patient: { reference: `Patient/${id}` },
      code: { text },
    }));
    return { status: 200, statusText: '200 OK', resource: searchBundle(resources) };
  }

  if (parsed.pathname === '/fhir/Condition') {
    const id = parsed.searchParams.get('patient') ?? '';
    const conditions = PATIENTS[id]?.conditions ?? [];
    const resources = conditions.map((text) => ({
      resourceType: 'Condition',
      subject: { reference: `Patient/${id}` },
      code: { text },
    }));
    return { status: 200, statusText: '200 OK', resource: searchBundle(resources) };
  }

  if (parsed.pathname === '/fhir/MedicationStatement') {
    if (currentMode === 'partial') {
      return {
        status: 500,
        statusText: '500 Internal Server Error',
        resource: outcome('exception', 'Fake Sanad MedicationStatement failed (mode=partial).'),
      };
    }
    const id = parsed.searchParams.get('patient') ?? '';
    const medications = PATIENTS[id]?.medications ?? [];
    const resources = medications.map((text) => ({
      resourceType: 'MedicationStatement',
      subject: { reference: `Patient/${id}` },
      medicationCodeableConcept: { text },
    }));
    return { status: 200, statusText: '200 OK', resource: searchBundle(resources) };
  }

  return { status: 404, statusText: '404 Not Found', resource: outcome('not-found', `No FHIR route for GET ${parsed.pathname}`) };
}

/** Validates required RapidMed audit/context headers on /fhir data calls. */
function checkFhirHeaders(req: IncomingMessage): string | null {
  const isBatch = req.method === 'POST';
  const actingUser = headerOf(req, 'x-acting-user');
  const purpose = headerOf(req, 'x-purpose-of-use');
  const basis = headerOf(req, 'x-access-basis');

  // Strict on POST /fhir batch (all RapidMed summary calls) and whenever audit headers are supplied.
  if (isBatch && !actingUser) return 'Missing required header X-Acting-User.';
  if ((isBatch || purpose !== null) && purpose !== 'ETREAT') return 'Header X-Purpose-Of-Use must be ETREAT.';
  if (basis === 'break-glass' && !headerOf(req, 'x-access-reason')) {
    return 'Header X-Access-Reason is required when X-Access-Basis is break-glass.';
  }
  return null;
}

/** Enforces the rolling 60 calls / 60 s limit on /fhir data calls. Returns Retry-After seconds if throttled. */
function checkRateLimit(): number | null {
  const now = Date.now();
  while (fhirTimestamps.length > 0 && now - fhirTimestamps[0]! >= rateWindowMs) {
    fhirTimestamps.shift();
  }
  if (fhirTimestamps.length >= rateLimit) {
    const oldest = fhirTimestamps[0] ?? now;
    return Math.max(1, Math.ceil((oldest + rateWindowMs - now) / 1000));
  }
  fhirTimestamps.push(now);
  return null;
}

async function handleAdmin(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<void> {
  if (req.method === 'POST' && pathname === '/admin/mode') {
    let parsed: { mode?: unknown; delay_ms?: unknown };
    try {
      parsed = JSON.parse((await readBody(req)) || '{}') as { mode?: unknown; delay_ms?: unknown };
    } catch {
      return send(res, 400, { error: 'Invalid JSON body.' }, 'application/json');
    }
    if (typeof parsed.mode !== 'string' || !VALID_MODES.includes(parsed.mode as AdminMode)) {
      return send(res, 400, { error: `mode must be one of: ${VALID_MODES.join(', ')}` }, 'application/json');
    }
    currentMode = parsed.mode as AdminMode;
    if (typeof parsed.delay_ms === 'number' && Number.isFinite(parsed.delay_ms) && parsed.delay_ms >= 0) {
      slowDelayMs = parsed.delay_ms;
    }
    return send(res, 200, { mode: currentMode, delay_ms: slowDelayMs }, 'application/json');
  }

  if (req.method === 'GET' && pathname === '/admin/log') {
    return send(res, 200, { mode: currentMode, delay_ms: slowDelayMs, count: requestLog.length, entries: requestLog }, 'application/json');
  }

  if (req.method === 'DELETE' && pathname === '/admin/log') {
    requestLog.length = 0;
    fhirTimestamps.length = 0;
    return send(res, 200, { cleared: true }, 'application/json');
  }

  send(res, 404, { error: `No admin route for ${req.method} ${pathname}` }, 'application/json');
}

async function handleFhirBatch(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<void> {
  let body: { resourceType?: unknown; type?: unknown; entry?: unknown };
  try {
    body = JSON.parse((await readBody(req)) || '{}') as { resourceType?: unknown; type?: unknown; entry?: unknown };
  } catch {
    recordLog(req, pathname, 400);
    return send(res, 400, outcome('invalid', 'Batch body must be valid JSON.'));
  }

  if (body.resourceType !== 'Bundle' || body.type !== 'batch' || !Array.isArray(body.entry)) {
    recordLog(req, pathname, 400);
    return send(res, 400, outcome('invalid', 'Expected a FHIR Bundle of type "batch" with an entry array.'));
  }

  const responseEntries = body.entry.map((item: unknown) => {
    const reqSpec = (item as { request?: { method?: string; url?: string } })?.request;
    if (!reqSpec || reqSpec.method !== 'GET' || typeof reqSpec.url !== 'string') {
      return {
        response: {
          status: '400 Bad Request',
          outcome: outcome('invalid', 'Only GET entries with a url are supported in batch.'),
        },
      };
    }
    const result = resolveFhirGet(reqSpec.url);
    if (result.status >= 400) {
      return { response: { status: result.statusText, outcome: result.resource } };
    }
    return { response: { status: result.statusText }, resource: result.resource };
  });

  recordLog(req, pathname, 200);
  send(res, 200, { resourceType: 'Bundle', type: 'batch-response', entry: responseEntries });
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://fake-sanad');

  if (req.method === 'GET' && url.pathname === '/health') {
    return send(res, 200, { status: 'ok', service: 'fake-sanad', mode: currentMode }, 'application/json');
  }

  if (url.pathname.startsWith('/admin/')) {
    return handleAdmin(req, res, url.pathname);
  }

  if (req.method === 'POST' && url.pathname === '/oauth/token') return issueToken(req, res);

  // SMART discovery: where to get a token and how to sign in.
  if (req.method === 'GET' && url.pathname === '/fhir/.well-known/smart-configuration') {
    return send(res, 200, {
      token_endpoint: tokenUrl,
      grant_types_supported: ['client_credentials'],
      token_endpoint_auth_methods_supported: ['private_key_jwt'],
      token_endpoint_auth_signing_alg_values_supported: ['ML-DSA-65'],
      scopes_supported: ALLOWED_SCOPES,
      capabilities: ['client-confidential-asymmetric'],
    }, 'application/json');
  }

  if (req.method === 'GET' && url.pathname === '/fhir/metadata') {
    return send(res, 200, { resourceType: 'CapabilityStatement', status: 'active', fhirVersion: '4.0.1', kind: 'instance' });
  }

  const isFhirData = url.pathname === '/fhir' || url.pathname.startsWith('/fhir/');
  if (isFhirData) {
    if (!hasValidToken(req)) {
      recordLog(req, url.pathname, 401);
      return send(res, 401, outcome('login', 'Send Authorization: Bearer with a token from /oauth/token.'));
    }

    if (currentMode === 'down') {
      recordLog(req, url.pathname, 503);
      req.socket.destroy();
      return;
    }

    if (currentMode === 'refuse') {
      recordLog(req, url.pathname, 503);
      return send(res, 503, outcome('transient', 'Fake Sanad is refusing requests (mode=refuse).'));
    }

    const headerError = checkFhirHeaders(req);
    if (headerError) {
      recordLog(req, url.pathname, 400);
      return send(res, 400, outcome('invalid', headerError));
    }

    const retryAfterS = checkRateLimit();
    if (retryAfterS !== null) {
      recordLog(req, url.pathname, 429);
      return send(
        res,
        429,
        outcome('throttled', `Rate limit of ${rateLimit} requests per 60 s exceeded.`),
        'application/fhir+json',
        { 'Retry-After': String(retryAfterS) },
      );
    }

    if (currentMode === 'slow') {
      await sleep(slowDelayMs);
    }

    if (req.method === 'POST' && url.pathname === '/fhir') {
      return handleFhirBatch(req, res, url.pathname);
    }

    if (req.method === 'GET') {
      const result = resolveFhirGet(`${url.pathname}${url.search}`);
      recordLog(req, url.pathname, result.status);
      return send(res, result.status, result.resource);
    }
  }

  send(res, 404, outcome('not-found', `No route for ${req.method} ${url.pathname}`));
}

function onRequest(req: IncomingMessage, res: ServerResponse): void {
  handle(req, res).catch((error: unknown) => {
    console.error(error);
    if (!res.headersSent) send(res, 500, outcome('exception', 'fake-sanad failed'));
  });
}

const server = tls
  ? // Like Sanad: TLS 1.3 only, and a handshake must use a hybrid ML-KEM group (RFC 10024).
    createTlsServer({ ...tls, minVersion: 'TLSv1.3', ecdhCurve: 'X25519MLKEM768:SecP256r1MLKEM768' }, onRequest)
  : createServer(onRequest);

function onListening(): void {
  const actual = (server.address() as AddressInfo).port;
  tokenUrl ||= `${tls ? 'https' : 'http'}://localhost:${actual}/oauth/token`;
  console.log(`fake-sanad listening on port ${actual}`);
}

// HOST=127.0.0.1 keeps it on this computer only (RapidMed.exe); unset, every interface (Docker).
if (process.env.HOST) server.listen(port, process.env.HOST, onListening);
else server.listen(port, onListening);
