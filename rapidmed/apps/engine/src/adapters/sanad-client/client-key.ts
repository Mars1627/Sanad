import { webcrypto } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { type AkpPrivateJwk, type AkpPublicJwk, ML_DSA_65, akpThumbprint } from './akp-jwk.js';

const { subtle } = webcrypto;

/** RapidMed's signing key for Sanad (SAD Section 4.4, ADR-005): ML-DSA-65, FIPS 204. */
export interface ClientKey {
  /** The RFC 7638 thumbprint, sent as "kid" in every client assertion. */
  kid: string;
  privateKey: webcrypto.CryptoKey;
  /** What Sanad registers for RapidMed: the public key only. */
  publicJwk: AkpPublicJwk;
}

export interface ClientKeyFiles {
  /** The private key, readable by the engine only. Never in git (.keys/ and the Docker volume). */
  keyFile: string;
  /** The public key as a JWK Set, written at every start, to be registered with Sanad. */
  jwksFile: string;
}

/**
 * Reads the engine's key, or makes one the first time. The public part is written to
 * jwksFile at every start, so the registration copy always matches the key in use.
 */
export async function loadOrCreateClientKey(files: ClientKeyFiles): Promise<{ key: ClientKey; created: boolean }> {
  let stored = await readStoredKey(files.keyFile);
  const created = stored === null;
  if (stored === null) {
    const pair = (await subtle.generateKey({ name: ML_DSA_65 }, true, ['sign', 'verify'])) as unknown as webcrypto.CryptoKeyPair;
    const privateJwk = (await subtle.exportKey('jwk', pair.privateKey)) as unknown as Partial<AkpPrivateJwk>;
    const publicJwk = (await subtle.exportKey('jwk', pair.publicKey)) as unknown as Partial<AkpPublicJwk>;
    if (!privateJwk.priv || !publicJwk.pub) throw new Error('This Node.js did not export the ML-DSA key as an AKP JWK');
    stored = { kty: 'AKP', alg: ML_DSA_65, pub: publicJwk.pub, priv: privateJwk.priv };
    await mkdir(dirname(files.keyFile), { recursive: true, mode: 0o700 });
    // 'wx': never overwrite a key that appeared in the meantime.
    await writeFile(files.keyFile, `${JSON.stringify(stored)}\n`, { mode: 0o600, flag: 'wx' });
  }

  const privateKey = await subtle.importKey('jwk', stored as unknown as webcrypto.JsonWebKey, { name: ML_DSA_65 }, false, ['sign']);
  const kid = akpThumbprint(stored);
  const publicJwk: AkpPublicJwk = { kty: 'AKP', alg: ML_DSA_65, use: 'sig', kid, pub: stored.pub };
  await mkdir(dirname(files.jwksFile), { recursive: true });
  await writeFile(files.jwksFile, `${JSON.stringify({ keys: [publicJwk] }, null, 2)}\n`, { mode: 0o644 });
  return { key: { kid, privateKey, publicJwk }, created };
}

async function readStoredKey(keyFile: string): Promise<AkpPrivateJwk | null> {
  let text: string;
  try {
    text = await readFile(keyFile, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  const jwk = JSON.parse(text) as Partial<AkpPrivateJwk>;
  if (jwk.kty !== 'AKP' || jwk.alg !== ML_DSA_65 || !jwk.pub || !jwk.priv) {
    throw new Error(`${keyFile} is not an ML-DSA-65 key (AKP JWK with pub and priv)`);
  }
  return jwk as AkpPrivateJwk;
}
