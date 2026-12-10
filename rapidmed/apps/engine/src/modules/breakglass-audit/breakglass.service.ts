import { Inject, Injectable, Logger } from '@nestjs/common';
import type { PatientSummary } from '@rapidmed/contracts';
import { PATIENT_SUMMARY_PORT, type PatientSummaryPort } from '../../adapters/sanad-client/index.js';
import { Database } from '../../platform/db/database.js';
import { ProblemException } from '../../platform/http/problem.js';
import type { AuthUser } from '../access/index.js';
import { AuditRepository } from './audit.repository.js';

/**
 * Break-glass and audit (owner: Marwan).
 *
 * Enforces break-glass reason presence, commits an append-only hash-chained
 * audit record in its own DB transaction FIRST, fails closed with 503
 * AUDIT_UNAVAILABLE if that write fails, and only then fetches from Sanad (ADR-006, QAS-5).
 */
@Injectable()
export class BreakglassService {
  private readonly logger = new Logger('BreakglassService');

  constructor(
    private readonly db: Database,
    private readonly audit: AuditRepository,
    @Inject(PATIENT_SUMMARY_PORT) private readonly sanad: PatientSummaryPort,
  ) {}

  async summary(
    request: { patient_ref: string; incident_id: string; reason?: string },
    user: AuthUser,
    access: 'consent' | 'break_glass',
  ): Promise<PatientSummary> {
    const trimmedReason = request.reason?.trim() ?? '';
    if (access === 'break_glass' && trimmedReason.length === 0) {
      throw new ProblemException(400, {
        code: 'REASON_MISSING',
        title: 'A reason is required for break-glass access',
        detail: 'Explain why the patient cannot give consent before opening their summary.',
      });
    }

    // Commit the audit row FIRST in its own transaction; fail closed if PostgreSQL cannot write it.
    try {
      await this.db.transaction((tx) =>
        this.audit.append(tx, {
          at: new Date().toISOString(),
          user_id: user.user_id,
          ambulance_id: user.ambulance_id,
          incident_id: request.incident_id,
          patient_ref: request.patient_ref,
          access,
          reason: access === 'break_glass' ? trimmedReason : null,
          offline: false,
          flagged_for_review: access === 'break_glass',
        }),
      );
    } catch (error) {
      this.logger.error('Failed to commit audit record; refusing summary fetch (fail closed)', (error as Error)?.stack);
      throw new ProblemException(503, {
        code: 'AUDIT_UNAVAILABLE',
        title: 'Audit log is unavailable',
        detail: 'The access could not be recorded in the audit log, so the patient summary was not fetched.',
      });
    }

    return this.sanad.fetchSummary({
      patient_ref: request.patient_ref,
      incident_id: request.incident_id,
      acting_user_id: user.user_id,
      access,
      ...(access === 'break_glass' ? { reason: trimmedReason } : {}),
    });
  }
}
