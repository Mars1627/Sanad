/**
 * How fake Sanad checks a module's sign-in, as Sanad does (SMART Backend Services,
 * private_key_jwt, RFC 7523): the client assertion must be signed with ML-DSA-65 (FIPS 204,
 * RFC 9964) by a key registered for the module, name the module as iss and sub and this
 * token URL as aud, run out within five minutes, and never be used twice.
 * It uses Node's own Web Crypto, the same library the engine signs with.
 */
import { webcrypto } from 'node:crypto';
import { readFile } from 'node:fs/promises';

export const ALG = 'ML-DSA-65';
/** SMART: exp no more than five minutes in the future. */
export const MAX_LIFETIME_S = 300;
/** Clock difference allowed between RapidMed and Sanad. */
export const SKEW_S = 30;
/** Sanad keeps at most two keys per module: the current one and, during a rotation, the next. */
export const MAX_KEYS = 2;

export interface RegisteredKey {
  kty: 'AKP';
  alg: string;
  kid: string;
  pub: string;
}

export interface CheckContext {
  clientId: string;
  tokenUrl: string;
  keys: RegisteredKey[];
  /** jti values already used, with the time (s) after which they can be forgotten. */
  seen: Map<string, number>;
  /** Now, in seconds. */
  now: number;
}

export type CheckResult = { ok: true } | { ok: false; reason: string };

/** Reads the module's registered public keys (a JWK Set). A missing file means none. */
export async function readRegisteredKeys(file: string): Promise<RegisteredKey[]> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const jwks = JSON.parse(text) as { keys?: Array<Partial<RegisteredKey>> };
  const keys = (jwks.keys ?? []).filter(
    (key): key is RegisteredKey => key.kty === 'AKP' && key.alg === ALG && typeof key.kid === 'string' && typeof key.pub === 'string',
  );
  if (keys.length > MAX_KEYS) throw new Error(`${file} holds ${keys.length} keys; a module may have at most ${MAX_KEYS}`);
  return keys;
}

export async function checkClientAssertion(assertion: string, ctx: CheckContext): Promise<CheckResult> {
  const fail = (reason: string): CheckResult => ({ ok: false, reason });
  const parts = assertion.split('.');
  if (parts.length !== 3) return fail('the client assertion is not a compact JWS');
  const [encodedHeader, encodedClaims, encodedSignature] = parts as [string, string, string];

  let header: Record<string, unknown>;
  let claims: Record<string, unknown>;
  try {
    header = JSON.parse(Buffer.from(encodedHeader, 'base64url').toString('utf8')) as Record<string, unknown>;
    claims = JSON.parse(Buffer.from(encodedClaims, 'base64url').toString('utf8')) as Record<string, unknown>;
  } catch {
    return fail('the client assertion is not valid JSON');
  }

  // Only ML-DSA-65: never "none", and no classical algorithm a quantum computer could forge.
  if (header.alg !== ALG) return fail(`alg must be ${ALG}`);
  if (header.typ !== 'JWT') return fail('typ must be JWT');
  const key = ctx.keys.find((registered) => registered.kid === header.kid);
  if (!key) return fail('no key with this kid is registered for the module');

  const publicKey = await webcrypto.subtle.importKey('jwk', { kty: 'AKP', alg: ALG, pub: key.pub } as webcrypto.JsonWebKey, { name: ALG }, false, ['verify']);
  const signature = Buffer.from(encodedSignature, 'base64url');
  const signed = new TextEncoder().encode(`${encodedHeader}.${encodedClaims}`);
  if (!(await webcrypto.subtle.verify({ name: ALG }, publicKey, signature, signed))) {
    return fail('the signature does not match the registered key');
  }

  if (claims.iss !== ctx.clientId || claims.sub !== ctx.clientId) return fail('iss and sub must both be the client_id');
  if (claims.aud !== ctx.tokenUrl) return fail(`aud must be ${ctx.tokenUrl}`);
  if (typeof claims.exp !== 'number') return fail('exp is missing');
  if (claims.exp + SKEW_S < ctx.now) return fail('the client assertion has expired');
  if (claims.exp > ctx.now + MAX_LIFETIME_S + SKEW_S) return fail('exp is more than five minutes ahead');
  if (typeof claims.jti !== 'string' || claims.jti === '') return fail('jti is missing');

  for (const [jti, forgetAfter] of ctx.seen) if (forgetAfter < ctx.now) ctx.seen.delete(jti);
  if (ctx.seen.has(claims.jti)) return fail('this jti was already used');
  ctx.seen.set(claims.jti, claims.exp + SKEW_S);
  return { ok: true };
}
