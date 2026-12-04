import { createHash, webcrypto } from 'node:crypto';

/**
 * ML-DSA keys as JSON Web Keys (RFC 9964): key type "AKP", the algorithm in "alg",
 * the public key in "pub" and the 32-byte seed in "priv", all base64url.
 */
export const ML_DSA_65 = 'ML-DSA-65';

export interface AkpPublicJwk {
  kty: 'AKP';
  alg: typeof ML_DSA_65;
  /** The public key, base64url (1,952 bytes for ML-DSA-65). */
  pub: string;
  /** The key's RFC 7638 thumbprint; Sanad finds the registered key by it. */
  kid?: string;
  use?: 'sig';
}

export interface AkpPrivateJwk {
  kty: 'AKP';
  alg: typeof ML_DSA_65;
  pub: string;
  /** The seed the key pair is made from. Never leaves the engine's key file. */
  priv: string;
}

/**
 * RFC 7638 thumbprint of an AKP key: SHA-256 over {"alg","kty","pub"} with no spaces,
 * members in that order (RFC 9964 names these three as the required members), base64url.
 */
export function akpThumbprint(jwk: Pick<AkpPublicJwk, 'alg' | 'kty' | 'pub'>): string {
  const canonical = JSON.stringify({ alg: jwk.alg, kty: jwk.kty, pub: jwk.pub });
  return createHash('sha256').update(canonical).digest('base64url');
}

let mlDsa: Promise<boolean> | undefined;

/** ML-DSA is in Node.js 24.7 and later (Web Crypto on OpenSSL 3.5). */
export function mlDsaAvailable(): Promise<boolean> {
  mlDsa ??= webcrypto.subtle.generateKey({ name: ML_DSA_65 }, false, ['sign', 'verify']).then(
    () => true,
    () => false,
  );
  return mlDsa;
}
