import { vi } from 'vitest';
import type { PatientSummaryPort } from '../../adapters/sanad-client/index.js';
import type { Database, Queryable } from '../../platform/db/database.js';
import { ProblemException } from '../../platform/http/problem.js';
import type { AuthUser } from '../access/index.js';
import type { AuditRepository } from './audit.repository.js';
import { BreakglassService } from './breakglass.service.js';

const paramedic: AuthUser = {
  user_id: 'u-paramedic1',
  username: 'paramedic1',
  display_name: 'Paramedic 1',
  role: 'paramedic',
  ambulance_id: 'amb-01',
  hospital_id: null,
};

const sampleSummary = {
  patient_ref: 'P-1029',
  source: 'sanad' as const,
  allergies: ['Penicillin'],
  conditions: ['Asthma'],
  medications: ['Salbutamol'],
  missing: [],
};

describe('BreakglassService', () => {
  it('commits the audit record BEFORE calling Sanad on break-glass', async () => {
    const order: string[] = [];

    const db = {
      transaction: vi.fn(async (work: (tx: Queryable) => Promise<unknown>) => {
        const res = await work({} as Queryable);
        order.push('audit-committed');
        return res;
      }),
    } as unknown as Database;

    const audit = {
      append: vi.fn(async (_tx, record) => {
        order.push(`audit-append:${record.access}:${record.flagged_for_review}`);
        return { ...record, seq: 1, hash: 'h1' };
      }),
    } as unknown as AuditRepository;

    const sanad: PatientSummaryPort = {
      fetchSummary: vi.fn(async () => {
        order.push('sanad-fetch');
        return sampleSummary;
      }),
      handOver: vi.fn(),
    };

    const service = new BreakglassService(db, audit, sanad);
    const result = await service.summary(
      { patient_ref: 'P-1029', incident_id: '11111111-1111-4111-8111-111111111111', reason: 'Patient unconscious' },
      paramedic,
      'break_glass',
    );

    expect(result).toEqual(sampleSummary);
    expect(order).toEqual(['audit-append:break_glass:true', 'audit-committed', 'sanad-fetch']);
  });

  it('fails closed with 503 AUDIT_UNAVAILABLE and NEVER calls Sanad if the DB write fails', async () => {
    const db = {
      transaction: vi.fn(async () => {
        throw new Error('relation "audit.access_record" does not exist');
      }),
    } as unknown as Database;

    const audit = { append: vi.fn() } as unknown as AuditRepository;
    const sanad: PatientSummaryPort = { fetchSummary: vi.fn(), handOver: vi.fn() };

    const service = new BreakglassService(db, audit, sanad);

    await expect(
      service.summary(
        { patient_ref: 'P-1029', incident_id: '11111111-1111-4111-8111-111111111111', reason: 'Unconscious' },
        paramedic,
        'break_glass',
      ),
    ).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(ProblemException);
      expect((err as ProblemException).getStatus()).toBe(503);
      expect((err as ProblemException).body.code).toBe('AUDIT_UNAVAILABLE');
      return true;
    });

    expect(sanad.fetchSummary).not.toHaveBeenCalled();
  });

  it('rejects break-glass with 400 REASON_MISSING before touching DB or Sanad', async () => {
    const db = { transaction: vi.fn() } as unknown as Database;
    const audit = { append: vi.fn() } as unknown as AuditRepository;
    const sanad: PatientSummaryPort = { fetchSummary: vi.fn(), handOver: vi.fn() };

    const service = new BreakglassService(db, audit, sanad);

    await expect(
      service.summary(
        { patient_ref: 'P-1029', incident_id: '11111111-1111-4111-8111-111111111111', reason: '   ' },
        paramedic,
        'break_glass',
      ),
    ).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(ProblemException);
      expect((err as ProblemException).getStatus()).toBe(400);
      expect((err as ProblemException).body.code).toBe('REASON_MISSING');
      return true;
    });

    expect(db.transaction).not.toHaveBeenCalled();
    expect(sanad.fetchSummary).not.toHaveBeenCalled();
  });

  it('logs consent reads with flagged_for_review=false and reason=null', async () => {
    const db = {
      transaction: vi.fn(async (work: (tx: Queryable) => Promise<unknown>) => work({} as Queryable)),
    } as unknown as Database;

    const audit = {
      append: vi.fn(async (_tx, record) => ({ ...record, seq: 1, hash: 'h1' })),
    } as unknown as AuditRepository;

    const sanad: PatientSummaryPort = { fetchSummary: vi.fn(async () => sampleSummary), handOver: vi.fn() };

    const service = new BreakglassService(db, audit, sanad);
    await service.summary(
      { patient_ref: 'P-1029', incident_id: '11111111-1111-4111-8111-111111111111' },
      paramedic,
      'consent',
    );

    expect(audit.append).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ access: 'consent', reason: null, flagged_for_review: false }),
    );
  });
});
