import { webcrypto } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ML_DSA_65, mlDsaAvailable } from './akp-jwk.js';
import { ASSERTION_LIFETIME_S, type AssertionSigner, createClientAssertion, mlDsaSigner } from './client-assertion.js';
import { loadOrCreateClientKey } from './client-key.js';

function decode(part: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>;
}

const claims = { clientId: 'rapidmed-engine', tokenUrl: 'https://sanad.example/oauth/token', now: Date.UTC(2026, 11, 3, 12, 0, 0) };

describe('client assertion (SMART Backend Services, private_key_jwt)', () => {
  // A stand-in signer, so the shape is checked on any Node.js version.
  const signed: Uint8Array[] = [];
  const signer: AssertionSigner = {
    alg: ML_DSA_65,
    kid: 'kid-1',
    async sign(data) {
      signed.push(data);
      return new Uint8Array([1, 2, 3]);
    },
  };

  it('has the header and claims SMART asks for, valid for two minutes only', async () => {
    const jws = await createClientAssertion(signer, claims);
    const [header, payload, signature] = jws.split('.');
    expect(decode(header!)).toEqual({ alg: 'ML-DSA-65', kid: 'kid-1', typ: 'JWT' });
    const body = decode(payload!);
    expect(body).toMatchObject({ iss: 'rapidmed-engine', sub: 'rapidmed-engine', aud: 'https://sanad.example/oauth/token', iat: claims.now / 1000 });
    expect(body.exp).toBe(claims.now / 1000 + ASSERTION_LIFETIME_S);
    expect(ASSERTION_LIFETIME_S).toBeLessThanOrEqual(300); // SMART: no more than five minutes ahead
    expect(signature).toBe(Buffer.from([1, 2, 3]).toString('base64url'));
    // The signature covers "header.payload" exactly.
    expect(new TextDecoder().decode(signed.at(-1))).toBe(`${header}.${payload}`);
  });

  it('never repeats a jti', async () => {
    const jtis = new Set<unknown>();
    for (let i = 0; i < 50; i += 1) jtis.add(decode((await createClientAssertion(signer, claims)).split('.')[1]!).jti);
    expect(jtis.size).toBe(50);
  });
});

const hasMlDsa = await mlDsaAvailable();

// Node.js 24.7 and later (as in CI and the Docker image); skipped on older versions.
describe.skipIf(!hasMlDsa)('client assertion signed with ML-DSA-65', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rapidmed-assertion-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('verifies with the registered public key, and fails once a claim is changed', async () => {
    const { key } = await loadOrCreateClientKey({ keyFile: join(dir, 'key.json'), jwksFile: join(dir, 'jwks.json') });
    const jws = await createClientAssertion(mlDsaSigner(key), claims);
    const [header, payload, signature] = jws.split('.') as [string, string, string];
    const sig = Buffer.from(signature, 'base64url');
    expect(sig.length).toBe(3309); // ML-DSA-65 signature size (FIPS 204)

    const publicKey = await webcrypto.subtle.importKey('jwk', key.publicJwk as unknown as webcrypto.JsonWebKey, { name: ML_DSA_65 }, false, ['verify']);
    const verify = (input: string) => webcrypto.subtle.verify({ name: ML_DSA_65 }, publicKey, sig, new TextEncoder().encode(input));
    expect(await verify(`${header}.${payload}`)).toBe(true);
    const forged = Buffer.from(JSON.stringify({ ...decode(payload), iss: 'someone-else' })).toString('base64url');
    expect(await verify(`${header}.${forged}`)).toBe(false);
  });
});
