import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { akpThumbprint, mlDsaAvailable } from './akp-jwk.js';
import { loadOrCreateClientKey } from './client-key.js';

const hasMlDsa = await mlDsaAvailable();

describe('RapidMed signing key for Sanad', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rapidmed-key-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('refuses a key file that is not an ML-DSA-65 AKP key', async () => {
    const keyFile = join(dir, 'wrong.json');
    writeFileSync(keyFile, JSON.stringify({ kty: 'EC', crv: 'P-256' }));
    await expect(loadOrCreateClientKey({ keyFile, jwksFile: join(dir, 'wrong.jwks.json') })).rejects.toThrow(/not an ML-DSA-65 key/);
  });

  // Node.js 24.7 and later (as in CI and the Docker image); skipped on older versions.
  it.skipIf(!hasMlDsa)('is made once, kept private, and its public half is written for registration', async () => {
    const files = { keyFile: join(dir, 'keys', 'sanad-client-key.json'), jwksFile: join(dir, 'registration', 'rapidmed.jwks.json') };
    const first = await loadOrCreateClientKey(files);
    expect(first.created).toBe(true);
    if (process.platform !== 'win32') expect(statSync(files.keyFile).mode & 0o077).toBe(0); // owner only

    const stored = JSON.parse(readFileSync(files.keyFile, 'utf8')) as Record<string, string>;
    expect(stored).toMatchObject({ kty: 'AKP', alg: 'ML-DSA-65' });
    expect(Buffer.from(stored.priv!, 'base64url').length).toBe(32); // the seed (RFC 9964)
    expect(Buffer.from(stored.pub!, 'base64url').length).toBe(1952);

    const jwks = JSON.parse(readFileSync(files.jwksFile, 'utf8')) as { keys: Array<Record<string, string>> };
    expect(jwks.keys).toEqual([{ kty: 'AKP', alg: 'ML-DSA-65', use: 'sig', kid: first.key.kid, pub: stored.pub }]);
    expect(first.key.kid).toBe(akpThumbprint({ kty: 'AKP', alg: 'ML-DSA-65', pub: stored.pub! }));

    const again = await loadOrCreateClientKey(files);
    expect(again.created).toBe(false);
    expect(again.key.kid).toBe(first.key.kid);
  });
});
