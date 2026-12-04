/**
 * Fake Sanad: a stand-in for Sanad PHDMS, which speaks HL7 FHIR R4 (SAD Table 12, I6).
 * Owner: Marwan (FHIR reads, limits, switches); sign-in: Omar. See README.md for what to add.
 *
 * Run: node server.ts   (Node 24.7+ for the ML-DSA sign-in; it runs TypeScript directly)
 * All patients here are made up (C4: synthetic data only).
 *
 * Settings: PORT (0 picks a free one and prints it), CLIENT_ID (RapidMed's client_id),
 * TOKEN_URL (this token URL as RapidMed sees it), REGISTERED_KEYS_FILE (RapidMed's public
 * keys, a JWK Set; by default the one `pnpm dev:engine` writes in apps/engine/.keys/), and
 * TLS_CERT_FILE with TLS_KEY_FILE to answer over TLS 1.3 with the hybrid ML-KEM key exchange
 * only, as Sanad does.
 */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { type IncomingMessage, type ServerResponse, createServer } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { checkClientAssertion, readRegisteredKeys } from './client-auth.ts';

const port = Number(process.env.PORT ?? 4002);
const clientId = process.env.CLIENT_ID ?? 'rapidmed-engine';
// Without a setting, the public key the engine writes when it runs on this computer (pnpm dev:engine).
const keysFile =
  process.env.REGISTERED_KEYS_FILE ?? fileURLToPath(new URL('../../apps/engine/.keys/sanad-client.jwks.json', import.meta.url));
const tls = process.env.TLS_CERT_FILE && process.env.TLS_KEY_FILE
  ? { cert: readFileSync(process.env.TLS_CERT_FILE), key: readFileSync(process.env.TLS_KEY_FILE) }
  : null;
let tokenUrl = process.env.TOKEN_URL ?? '';

/** What a module may be given: read-only access to the parts of a summary. */
const ALLOWED_SCOPES = ['system/Patient.rs', 'system/AllergyIntolerance.rs', 'system/Condition.rs', 'system/MedicationStatement.rs'];
/** SMART Backend Services: an access token lives at most five minutes. */
const TOKEN_LIFETIME_S = 300;

const tokens = new Map<string, { expiresAt: number; scope: string }>();
const seenJti = new Map<string, number>();

function send(res: ServerResponse, status: number, body: unknown, type = 'application/fhir+json'): void {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function outcome(code: string, diagnostics: string): unknown {
  return { resourceType: 'OperationOutcome', issue: [{ severity: 'error', code, diagnostics }] };
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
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

/** One made-up patient, so the frame has something to return. */
const allergiesOf: Record<string, string[]> = {
  'P-1029': ['Penicillin'],
};

function bundle(resources: unknown[]): unknown {
  return {
    resourceType: 'Bundle',
    type: 'searchset',
    total: resources.length,
    entry: resources.map((resource) => ({ resource })),
  };
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://fake-sanad');

  if (req.method === 'GET' && url.pathname === '/health') {
    return send(res, 200, { status: 'ok', service: 'fake-sanad' }, 'application/json');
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

  if (url.pathname.startsWith('/fhir/') && !hasValidToken(req)) {
    return send(res, 401, outcome('login', 'Send Authorization: Bearer with a token from /oauth/token.'));
  }

  if (req.method === 'GET' && url.pathname === '/fhir/AllergyIntolerance') {
    const patient = url.searchParams.get('patient') ?? '';
    const resources = (allergiesOf[patient] ?? []).map((text) => ({
      resourceType: 'AllergyIntolerance',
      patient: { reference: `Patient/${patient}` },
      code: { text },
    }));
    return send(res, 200, bundle(resources));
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

server.listen(port, () => {
  const actual = (server.address() as AddressInfo).port;
  tokenUrl ||= `${tls ? 'https' : 'http'}://localhost:${actual}/oauth/token`;
  console.log(`fake-sanad listening on port ${actual}`);
});
