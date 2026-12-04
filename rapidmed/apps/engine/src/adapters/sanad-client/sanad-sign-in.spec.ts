import { ProblemException } from '../../platform/http/problem.js';
import { RENEW_BEFORE_MS, SANAD_SCOPE, SanadTokens } from './sanad-sign-in.js';

const settings = { tokenUrl: 'http://sanad.test/oauth/token', clientId: 'rapidmed-engine', timeoutMs: 2000 };

function tokenAnswer(token: string, expiresIn = 300): Response {
  return new Response(JSON.stringify({ access_token: token, token_type: 'bearer', expires_in: expiresIn, scope: SANAD_SCOPE }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

describe('Sanad access tokens', () => {
  let clock: number;
  let requests: Array<{ url: string; init: RequestInit }>;
  let answers: Array<() => Response | Promise<Response>>;
  const errors: string[] = [];
  let assertions = 0;

  const fakeFetch = (async (url: string, init: RequestInit) => {
    requests.push({ url, init });
    const next = answers.shift();
    if (!next) throw new Error('no answer planned');
    return next();
  }) as unknown as typeof fetch;

  function tokens(): SanadTokens {
    return new SanadTokens(settings, async (claims) => `assertion-${(assertions += 1)}-${claims.clientId}-${claims.tokenUrl}`, fakeFetch, () => clock, (message) => errors.push(message));
  }

  beforeEach(() => {
    clock = 1_000_000;
    requests = [];
    answers = [];
    errors.length = 0;
    assertions = 0;
  });

  it('asks with client credentials and a signed assertion, as SMART Backend Services says', async () => {
    answers.push(() => tokenAnswer('t-1'));
    expect(await tokens().bearer()).toBe('t-1');
    expect(requests).toHaveLength(1);
    expect(requests[0]!.url).toBe(settings.tokenUrl);
    expect(requests[0]!.init.method).toBe('POST');
    const form = new URLSearchParams(String(requests[0]!.init.body));
    expect(Object.fromEntries(form)).toEqual({
      grant_type: 'client_credentials',
      scope: SANAD_SCOPE,
      client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
      client_assertion: 'assertion-1-rapidmed-engine-http://sanad.test/oauth/token',
    });
    expect(form.has('client_secret')).toBe(false);
  });

  it('reuses a token until a minute before it runs out, then signs a new assertion', async () => {
    const source = tokens();
    answers.push(() => tokenAnswer('t-1'), () => tokenAnswer('t-2'));
    expect(await source.bearer()).toBe('t-1');
    clock += 300_000 - RENEW_BEFORE_MS - 1;
    expect(await source.bearer()).toBe('t-1');
    clock += 1;
    expect(await source.bearer()).toBe('t-2');
    expect(requests).toHaveLength(2);
    expect(assertions).toBe(2); // a fresh assertion, with a fresh jti, every time
  });

  it('shares one request among calls that need a token at the same moment', async () => {
    const source = tokens();
    let release!: () => void;
    answers.push(() => new Promise<Response>((resolve) => (release = () => resolve(tokenAnswer('t-1')))));
    const waiting = Promise.all([source.bearer(), source.bearer(), source.bearer()]);
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    release();
    expect(await waiting).toEqual(['t-1', 't-1', 't-1']);
  });

  it('asks again after forget(), for example after Sanad answers 401 to a token', async () => {
    const source = tokens();
    answers.push(() => tokenAnswer('t-1'), () => tokenAnswer('t-2'));
    await source.bearer();
    source.forget();
    expect(await source.bearer()).toBe('t-2');
  });

  it('answers 503 SANAD_UNAVAILABLE when Sanad refuses the sign-in, and logs why', async () => {
    answers.push(() => new Response(JSON.stringify({ error: 'invalid_client', error_description: 'unknown kid' }), { status: 401 }));
    const failure = await tokens().bearer().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ProblemException);
    expect((failure as ProblemException).getStatus()).toBe(503);
    expect((failure as ProblemException).body.code).toBe('SANAD_UNAVAILABLE');
    expect(errors[0]).toContain('invalid_client unknown kid');
  });

  it('answers 503 when Sanad does not answer, or answers without a token', async () => {
    answers.push(() => {
      throw new TypeError('fetch failed');
    });
    await expect(tokens().bearer()).rejects.toMatchObject({ body: { code: 'SANAD_UNAVAILABLE' } });
    answers.push(() => new Response(JSON.stringify({ token_type: 'bearer' }), { status: 200 }));
    await expect(tokens().bearer()).rejects.toMatchObject({ body: { code: 'SANAD_UNAVAILABLE' } });
    expect(errors).toHaveLength(0); // an outage is not a key problem
  });

  it('tries again on the next call after a failure', async () => {
    const source = tokens();
    answers.push(() => new Response('{}', { status: 503 }), () => tokenAnswer('t-1'));
    await expect(source.bearer()).rejects.toBeInstanceOf(ProblemException);
    expect(await source.bearer()).toBe('t-1');
  });
});
