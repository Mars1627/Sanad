import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { mlDsaAvailable } from '../src/adapters/sanad-client/akp-jwk.js';
import { type StoredAuditRecord, verifyChain } from '../src/modules/breakglass-audit/audit-hash.js';
import { authorized, hasDatabase, signIn, startTestEngine, type TestEngine } from './support/engine.js';
import { type FakeSanad, startFakeSanad } from './support/fake-sanad.js';

const hasMlDsa = await mlDsaAvailable();

describe.skipIf(!hasDatabase || !hasMlDsa)('Break-glass & immutable audit (QAS-5 integration)', () => {
  const keyDir = mkdtempSync(join(tmpdir(), 'rapidmed-bg-e2e-'));
  const keyFile = join(keyDir, 'sanad-client-key.json');
  const jwksFile = join(keyDir, 'rapidmed.jwks.json');

  let sanad: FakeSanad;
  let engine: TestEngine;
  let paramedicToken: string;
  let supervisorToken: string;
  let db: pg.Client;

  beforeAll(async () => {
    sanad = await startFakeSanad({
      REGISTERED_KEYS_FILE: jwksFile,
      CLIENT_ID: 'rapidmed-engine',
      RATE_LIMIT: '1000',
    });
    engine = await startTestEngine({
      SANAD_BASE_URL: sanad.url,
      SANAD_TOKEN_URL: sanad.tokenUrl,
      SANAD_CLIENT_KEY_FILE: keyFile,
      SANAD_CLIENT_JWKS_FILE: jwksFile,
      SANAD_RATE_LIMIT: '1000',
    });
    paramedicToken = (await signIn(engine.baseUrl, 'paramedic1')).token;
    supervisorToken = (await signIn(engine.baseUrl, 'supervisor1')).token;
    db = new pg.Client({ connectionString: engine.databaseUrl });
    await db.connect();
  }, 30_000);

  afterAll(async () => {
    await db?.end();
    await engine?.close();
    await sanad?.close();
    rmSync(keyDir, { recursive: true, force: true });
  });

  async function readAllAuditRows(): Promise<StoredAuditRecord[]> {
    const res = await db.query(
      `SELECT seq, at, user_id, ambulance_id, incident_id, patient_ref,
              access, reason, offline, flagged_for_review, prev_hash, hash
       FROM audit.access_record ORDER BY seq ASC`,
    );
    return res.rows.map((r) => ({
      seq: Number(r.seq),
      at: new Date(r.at).toISOString(),
      user_id: r.user_id,
      ambulance_id: r.ambulance_id,
      incident_id: r.incident_id,
      patient_ref: r.patient_ref,
      access: r.access,
      reason: r.reason,
      offline: r.offline,
      flagged_for_review: r.flagged_for_review,
      prev_hash: r.prev_hash,
      hash: r.hash,
    }));
  }

  it('completes 200 break-glass reads (95% < 3 s) with 100% hash-chained audit records', async () => {
    const durations: number[] = [];
    for (let i = 0; i < 200; i += 1) {
      const start = performance.now();
      const res = await fetch(`${engine.baseUrl}/api/v1/summaries/break-glass`, {
        method: 'POST',
        headers: authorized(paramedicToken),
        body: JSON.stringify({
          patient_ref: 'P-1029',
          incident_id: randomUUID(),
          reason: `Emergency unconscious #${i + 1}`,
        }),
      });
      durations.push(performance.now() - start);
      expect(res.status).toBe(200);
      const body = (await res.json()) as { allergies: string[]; conditions: string[]; medications: string[] };
      expect(body.allergies).toContain('Penicillin');
    }

    const under3s = durations.filter((ms) => ms < 3000).length;
    expect(under3s).toBeGreaterThanOrEqual(190); // >= 95%

    const rows = await readAllAuditRows();
    expect(rows.length).toBeGreaterThanOrEqual(200);
    expect(rows.every((r) => r.flagged_for_review === true)).toBe(true);
    expect(verifyChain(rows)).toEqual({ ok: true });
  }, 60_000);

  it('rejects 50 break-glass requests missing a reason with 400 REASON_MISSING and writes 0 audit rows', async () => {
    const beforeCount = (await readAllAuditRows()).length;

    for (let i = 0; i < 50; i += 1) {
      const body = i % 2 === 0
        ? { patient_ref: 'P-1029', incident_id: randomUUID() }
        : { patient_ref: 'P-1029', incident_id: randomUUID(), reason: '   ' };
      const res = await fetch(`${engine.baseUrl}/api/v1/summaries/break-glass`, {
        method: 'POST',
        headers: authorized(paramedicToken),
        body: JSON.stringify(body),
      });
      expect(res.status).toBe(400);
      const problem = (await res.json()) as { code: string };
      expect(problem.code).toBe('REASON_MISSING');
    }

    const afterCount = (await readAllAuditRows()).length;
    expect(afterCount).toBe(beforeCount);
  });

  it('blocks 20 direct UPDATE, DELETE, and TRUNCATE attempts on audit.access_record', async () => {
    let blocked = 0;
    for (let i = 0; i < 20; i += 1) {
      const sql =
        i % 3 === 0
          ? `UPDATE audit.access_record SET reason = 'tampered' WHERE seq = 1`
          : i % 3 === 1
            ? `DELETE FROM audit.access_record WHERE seq = 1`
            : `TRUNCATE audit.access_record`;
      try {
        await db.query(sql);
      } catch {
        blocked += 1;
      }
    }
    expect(blocked).toBe(20);
    expect(verifyChain(await readAllAuditRows())).toEqual({ ok: true });
  });

  it('fails closed with 503 AUDIT_UNAVAILABLE and makes 0 Sanad calls when the audit table is unavailable', async () => {
    await fetch(`${sanad.url}/admin/log`, { method: 'DELETE' });

    await db.query('ALTER TABLE audit.access_record RENAME TO access_record_unavailable');
    try {
      const res = await fetch(`${engine.baseUrl}/api/v1/summaries/break-glass`, {
        method: 'POST',
        headers: authorized(paramedicToken),
        body: JSON.stringify({
          patient_ref: 'P-1029',
          incident_id: randomUUID(),
          reason: 'Should fail closed',
        }),
      });
      expect(res.status).toBe(503);
      const problem = (await res.json()) as { code: string };
      expect(problem.code).toBe('AUDIT_UNAVAILABLE');
    } finally {
      await db.query('ALTER TABLE audit.access_record_unavailable RENAME TO access_record');
    }

    const logRes = (await (await fetch(`${sanad.url}/admin/log`)).json()) as { count: number };
    expect(logRes.count).toBe(0);
  });

  it('records offline summary_read entries from the tablet outbox in the same hash chain', async () => {
    const incidentId = randomUUID();
    const res = await fetch(`${engine.baseUrl}/api/v1/entries`, {
      method: 'POST',
      headers: authorized(paramedicToken),
      body: JSON.stringify({
        device_id: randomUUID(),
        entries: [
          {
            entry_id: randomUUID(),
            seq: 1,
            incident_id: incidentId,
            kind: 'summary_read',
            recorded_at: new Date().toISOString(),
            payload: {
              patient_ref: 'P-1030',
              access: 'break_glass',
              reason: 'Offline trauma read',
            },
          },
        ],
      }),
    });
    expect(res.status).toBe(200);

    const rows = await readAllAuditRows();
    const offlineRow = rows.find((r) => r.incident_id === incidentId);
    expect(offlineRow).toBeDefined();
    expect(offlineRow?.offline).toBe(true);
    expect(offlineRow?.patient_ref).toBe('P-1030');
    expect(verifyChain(rows)).toEqual({ ok: true });
  });

  it('sends a reason with a dash or in Arabic to Sanad whole (percent-encoded header)', async () => {
    await fetch(`${sanad.url}/admin/log`, { method: 'DELETE' });
    const reasons = ['Altered mental status — unable to consent', 'المريض فاقد الوعي'];
    for (const reason of reasons) {
      const res = await fetch(`${engine.baseUrl}/api/v1/summaries/break-glass`, {
        method: 'POST',
        headers: authorized(paramedicToken),
        body: JSON.stringify({ patient_ref: 'P-1030', incident_id: randomUUID(), reason }),
      });
      expect(res.status).toBe(200);
    }
    const log = (await (await fetch(`${sanad.url}/admin/log`)).json()) as {
      entries: Array<{ access_basis: string | null; access_reason: string | null }>;
    };
    expect(log.entries.map((e) => e.access_reason)).toEqual(reasons);
    expect(log.entries.every((e) => e.access_basis === 'break-glass')).toBe(true);
  });

  it('allows supervisor to list a 1-month window in < 1 min and forbids paramedics with 403', async () => {
    const now = Date.now();
    const from = encodeURIComponent(new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString());
    const to = encodeURIComponent(new Date(now + 60_000).toISOString());

    const forbiddenRes = await fetch(`${engine.baseUrl}/api/v1/audit/records?from=${from}&to=${to}&flagged_only=true`, {
      headers: authorized(paramedicToken),
    });
    expect(forbiddenRes.status).toBe(403);

    const start = performance.now();
    const okRes = await fetch(`${engine.baseUrl}/api/v1/audit/records?from=${from}&to=${to}&flagged_only=true`, {
      headers: authorized(supervisorToken),
    });
    const elapsedMs = performance.now() - start;
    expect(okRes.status).toBe(200);
    expect(elapsedMs).toBeLessThan(60_000);

    const data = (await okRes.json()) as { records: Array<{ seq: number; flagged_for_review: boolean }> };
    expect(data.records.length).toBeGreaterThanOrEqual(200);
    expect(data.records[0]!.seq).toBeGreaterThan(data.records[1]!.seq); // newest first
  });
});
