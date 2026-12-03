import { DEMO_ACCOUNTS } from '../src/modules/access/index.js';
import { authorized, hasDatabase, signIn, startTestEngine, type TestEngine } from './support/engine.js';

/**
 * The frame works end to end: migrations, demo accounts, sign-in for the three
 * roles (US-01), role checks and the one error format, against a real database.
 */
describe.skipIf(!hasDatabase)('Project setup (integration)', () => {
  let engine: TestEngine;

  beforeAll(async () => {
    engine = await startTestEngine();
  });

  afterAll(async () => {
    await engine?.close();
  });

  it('reports itself healthy, with the database up', async () => {
    const response = await fetch(`${engine.baseUrl}/api/v1/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: 'ok', database: 'up' });
  });

  it('signs in every demo account, and gives the portal roles the events cookie only', async () => {
    for (const account of DEMO_ACCOUNTS) {
      const { token, cookie } = await signIn(engine.baseUrl, account.username);
      expect(token.split('.')).toHaveLength(3);
      if (account.role === 'paramedic') expect(cookie).toBeNull();
      else expect(cookie).toMatch(/^rapidmed_events=/);
    }
  });

  it('answers a wrong password with 401 in the problem format', async () => {
    const response = await fetch(`${engine.baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'paramedic1', password: 'wrong' }),
    });
    expect(response.status).toBe(401);
    expect(response.headers.get('content-type')).toContain('application/problem+json');
    expect(await response.json()).toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
  });

  it('checks the role on each endpoint', async () => {
    const paramedic = await signIn(engine.baseUrl, 'paramedic1');
    const supervisor = await signIn(engine.baseUrl, 'supervisor1');

    expect((await fetch(`${engine.baseUrl}/api/v1/hospitals`)).status).toBe(401);
    expect((await fetch(`${engine.baseUrl}/api/v1/hospitals`, { headers: authorized(paramedic.token) })).status).toBe(403);
    expect((await fetch(`${engine.baseUrl}/api/v1/hospitals`, { headers: authorized(supervisor.token) })).status).toBe(200);
  });

  it('keeps a coordinator to their own hospital', async () => {
    const coordinator = await signIn(engine.baseUrl, 'coordinator1');
    const own = await fetch(`${engine.baseUrl}/api/v1/hospitals/h-01/capacity`, { headers: authorized(coordinator.token) });
    const other = await fetch(`${engine.baseUrl}/api/v1/hospitals/h-02/capacity`, { headers: authorized(coordinator.token) });
    expect(own.status).toBe(200);
    expect(other.status).toBe(403);
  });

  it('refuses a request that does not match the contract, naming the wrong fields', async () => {
    const paramedic = await signIn(engine.baseUrl, 'paramedic1');
    const response = await fetch(`${engine.baseUrl}/api/v1/destinations`, {
      method: 'POST',
      headers: authorized(paramedic.token),
      body: JSON.stringify({ incident_id: 'not-a-uuid', location: { lat: 31.2, lon: 29.9 }, bed_type: 'resuscitation' }),
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as { code: string; errors: Array<{ path: string }> };
    expect(body.code).toBe('VALIDATION_FAILED');
    expect(body.errors.map((e) => e.path)).toEqual(['incident_id']);
  });
});
