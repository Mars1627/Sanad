import { randomUUID, webcrypto } from 'node:crypto';
import { ML_DSA_65 } from './akp-jwk.js';
import type { ClientKey } from './client-key.js';

/**
 * The client assertion RapidMed signs to get a Sanad access token: SMART Backend Services,
 * private_key_jwt (RFC 7523), signed with ML-DSA-65 (FIPS 204) as RFC 9964 defines for JOSE.
 * Sanad keeps no secret that could pass for RapidMed; it checks the signature with the
 * public key registered for RapidMed's module.
 */
export interface AssertionSigner {
  alg: string;
  kid: string;
  sign(data: Uint8Array): Promise<Uint8Array>;
}

export interface AssertionClaims {
  /** RapidMed's client_id at Sanad: both iss and sub. */
  clientId: string;
  /** Sanad's token URL: the aud claim. */
  tokenUrl: string;
  /** Now, in milliseconds. */
  now: number;
}

/** SMART allows at most five minutes; the assertion is used at once, so two are plenty. */
export const ASSERTION_LIFETIME_S = 120;

export async function createClientAssertion(signer: AssertionSigner, claims: AssertionClaims): Promise<string> {
  const iat = Math.floor(claims.now / 1000);
  const header = { alg: signer.alg, kid: signer.kid, typ: 'JWT' };
  const payload = {
    iss: claims.clientId,
    sub: claims.clientId,
    aud: claims.tokenUrl,
    iat,
    exp: iat + ASSERTION_LIFETIME_S,
    // One-time use: Sanad refuses a jti it has seen.
    jti: randomUUID(),
  };
  const signingInput = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}`;
  const signature = await signer.sign(new TextEncoder().encode(signingInput));
  return `${signingInput}.${Buffer.from(signature).toString('base64url')}`;
}

/** Pure ML-DSA-65 with an empty context, as RFC 9964 requires. */
export function mlDsaSigner(key: ClientKey): AssertionSigner {
  return {
    alg: ML_DSA_65,
    kid: key.kid,
    async sign(data) {
      return new Uint8Array(await webcrypto.subtle.sign({ name: ML_DSA_65 }, key.privateKey, data));
    },
  };
}

function base64url(text: string): string {
  return Buffer.from(text, 'utf8').toString('base64url');
}
