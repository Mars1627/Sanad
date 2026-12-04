import { generateKeyPairSync, randomUUID, sign as classicalSign, webcrypto } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ML_DSA_65, mlDsaAvailable } from '../src/adapters/sanad-client/akp-jwk.js';
import { createClientAssertion, mlDsaSigner } from '../src/adapters/sanad-client/client-assertion.js';
import { type ClientKey, loadOrCreateClientKey } from '../src/adapters/sanad-client/client-key.js';
import { SANAD_SCOPE, SanadSignIn, SanadTokens } from '../src/adapters/sanad-client/sanad-sign-in.js';
import { hasDatabase, startTestEngine } from './support/engine.js';
import { type FakeSanad, startFakeSanad } from './support/fake-sanad.js';

const hasMlDsa = await mlDsaAvailable();
const CLIENT_ID = 'rapidmed-engine';

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** Signs any header and claims with ML-DSA-65, to try assertions the engine would never make. */
async function signWith(key: ClientKey, header: object, claims: object): Promise<string> {
  const input = `${b64(header)}.${b64(claims)}`;
  const signature = await webcrypto.subtle.sign({ name: ML_DSA_65 }, key.privateKey, new TextEncoder().encode(input));
  return `${input}.${Buffer.from(signature).toString('base64url')}`;
}

// ML-DSA is in Node.js 24.7 and later, as in CI and the Docker image; older versions skip this file.
describe.skipIf(!hasMlDsa)('Sign-in to Sanad with an ML-DSA-65 client assertion (integration)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rapidmed-sanad-sign-in-'));
  const files = { keyFile: join(dir, 'keys', 'sanad-client-key.json'), jwksFile: join(dir, 'registration', 'rapidmed.jwks.json') };
  let key: ClientKey;
  let sanad: FakeSanad;

  beforeAll(async () => {
    ({ key } = await loadOrCreateClientKey(files));
    // Registration: fake Sanad reads RapidMed's public key from the JWK Set the engine wrote.
    sanad = await startFakeSanad({ REGISTERED_KEYS_FILE: files.jwksFile, CLIENT_ID });
  });

  afterAll(async () => {
    await sanad?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const now = () => Math.floor(Date.now() / 1000);
  const goodClaims = () => ({ iss: CLIENT_ID, sub: CLIENT_ID, aud: sanad.tokenUrl, iat: now(), exp: now() + 120, jti: randomUUID() });
  const header = () => ({ alg: 'ML-DSA-65', kid: key.kid, typ: 'JWT' });

  async function askForToken(assertion: string): Promise<{ status: number; body: Record<string, unknown> }> {
    const response = await fetch(sanad.tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        scope: SANAD_SCOPE,
        client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
        client_assertion: assertion,
      }),
    });
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  }

  it('gives an opaque token for a correctly signed assertion, and FHIR reads need that token', async () => {
    const tokens = new SanadTokens({ tokenUrl: sanad.tokenUrl, clientId: CLIENT_ID, timeoutMs: 2000 }, (claims) =>
      createClientAssertion(mlDsaSigner(key), claims),
    );
    const token = await tokens.bearer();
    const read = (authorization?: string) =>
      fetch(`${sanad.url}/fhir/AllergyIntolerance?patient=P-1029`, { headers: authorization ? { authorization } : {} });

    expect((await read()).status).toBe(401);
    expect((await read('Bearer made-up-token')).status).toBe(401);
    const answer = await read(`Bearer ${token}`);
    expect(answer.status).toBe(200);
    expect(((await answer.json()) as { total: number }).total).toBe(1);
  });

  it('refuses an assertion that is used a second time (replay)', async () => {
    const assertion = await signWith(key, header(), goodClaims());
    expect((await askForToken(assertion)).status).toBe(200);
    const again = await askForToken(assertion);
    expect(again).toMatchObject({ status: 401, body: { error: 'invalid_client' } });
    expect(again.body.error_description).toMatch(/jti was already used/);
  });

  it.each([
    ['another audience', { aud: 'https://somewhere-else/oauth/token' }, /aud must be/],
    ['another client as issuer', { iss: 'other-module' }, /iss and sub/],
    ['an expiry more than five minutes ahead', { exp: Math.floor(Date.now() / 1000) + 600 }, /five minutes/],
    ['an expired assertion', { exp: Math.floor(Date.now() / 1000) - 120 }, /expired/],
    ['no jti', { jti: undefined }, /jti is missing/],
  ])('refuses %s', async (_name, change, reason) => {
    const result = await askForToken(await signWith(key, header(), { ...goodClaims(), ...change }));
    expect(result).toMatchObject({ status: 401, body: { error: 'invalid_client' } });
    expect(result.body.error_description).toMatch(reason);
  });

  it('refuses a claim changed after signing', async () => {
    const claims = goodClaims();
    const [h, , s] = (await signWith(key, header(), claims)).split('.');
    const forged = `${h}.${b64({ ...claims, exp: claims.exp + 60 })}.${s}`;
    const result = await askForToken(forged);
    expect(result.status).toBe(401);
    expect(result.body.error_description).toMatch(/signature does not match/);
  });

  it('refuses a key that was never registered, even a valid ML-DSA-65 one', async () => {
    const other = await loadOrCreateClientKey({ keyFile: join(dir, 'other', 'key.json'), jwksFile: join(dir, 'other', 'jwks.json') });
    const result = await askForToken(await createClientAssertion(mlDsaSigner(other.key), { clientId: CLIENT_ID, tokenUrl: sanad.tokenUrl, now: Date.now() }));
    expect(result.status).toBe(401);
    expect(result.body.error_description).toMatch(/no key with this kid/);
  });

  it('refuses every algorithm but ML-DSA-65: a classical ECDSA signature and "none"', async () => {
    const ecdsa = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const input = `${b64({ alg: 'ES256', kid: key.kid, typ: 'JWT' })}.${b64(goodClaims())}`;
    const es256 = `${input}.${classicalSign('sha256', Buffer.from(input), { key: ecdsa.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
    expect((await askForToken(es256)).body.error_description).toMatch(/alg must be ML-DSA-65/);
    const none = `${b64({ alg: 'none', typ: 'JWT' })}.${b64(goodClaims())}.`;
    expect((await askForToken(none)).body.error_description).toMatch(/alg must be ML-DSA-65/);
  });

  it.skipIf(!hasDatabase)('the engine makes its key at start and signs in to Sanad with it', async () => {
    const engineKeys = mkdtempSync(join(tmpdir(), 'rapidmed-engine-key-'));
    const jwksFile = join(engineKeys, 'rapidmed.jwks.json');
    // Fake Sanad reads the registered keys at each sign-in, so it may start before the engine writes them.
    const registry = await startFakeSanad({ REGISTERED_KEYS_FILE: jwksFile, CLIENT_ID });
    const engine = await startTestEngine({
      SANAD_BASE_URL: registry.url,
      SANAD_CLIENT_KEY_FILE: join(engineKeys, 'key.json'),
      SANAD_CLIENT_JWKS_FILE: jwksFile,
    });
    try {
      const signIn = engine.app.get(SanadSignIn, { strict: false });
      expect(await signIn.bearer()).toMatch(/^[A-Za-z0-9_-]{43}$/);
    } finally {
      await engine.close();
      await registry.close();
      rmSync(engineKeys, { recursive: true, force: true });
    }
  });
});
