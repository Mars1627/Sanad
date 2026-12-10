import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import type { PatientSummary } from '@rapidmed/contracts';
import { APP_CONFIG, type AppConfig } from '../../platform/config.js';
import type { Queryable } from '../../platform/db/database.js';
import { ProblemException, problems } from '../../platform/http/problem.js';
import { buildSummaryBatch, mapBatchResponseToSummary } from './fhir-mapping.js';
import type { PatientSummaryPort, SummaryRequest } from './patient-summary.port.js';
import { SanadRateLimiter } from './rate-limiter.js';
import { SanadSignIn, sanadUnavailable } from './sanad-sign-in.js';

/**
 * Sanad FHIR client (owner: Marwan; sign-in: Omar).
 *
 * Fetches Patient, AllergyIntolerance, Condition, and MedicationStatement in one
 * FHIR R4 batch call behind a sliding-window priority rate limiter (60 calls/60 s,
 * 3 slots reserved for break-glass) and a 2 s per-request timeout (ADR-005, QAS-6).
 */
@Injectable()
export class SanadClientAdapter implements PatientSummaryPort, OnModuleDestroy {
  private readonly logger = new Logger('SanadClient');
  private readonly limiter: SanadRateLimiter;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly signIn: SanadSignIn,
  ) {
    // 60_250 ms adds a small 250 ms buffer over Sanad's 60 s window to avoid clock/transit jitter 429s.
    this.limiter = new SanadRateLimiter({
      limit: config.sanadRateLimit,
      breakGlassSlots: config.sanadBreakGlassSlots,
      windowMs: 60_250,
      maxWaitMs: 61_000,
      maxWaiting: 60,
    });
  }

  onModuleDestroy(): void {
    this.limiter.destroy();
  }

  async fetchSummary(request: SummaryRequest): Promise<PatientSummary> {
    await this.limiter.acquire(request.access);

    let response = await this.sendBatch(request, await this.signIn.bearer());
    if (response.status === 401) {
      // Token expired or rotated on Sanad's side: forget cached token and retry once.
      this.signIn.forget();
      response = await this.sendBatch(request, await this.signIn.bearer());
    }

    if (response.status === 404) {
      throw problems.notFound(`Patient ${request.patient_ref} was not found in Sanad.`);
    }

    if (response.status === 429) {
      const retryRaw = Number.parseInt(response.headers.get('retry-after') ?? '', 10);
      const retryAfterS = Number.isFinite(retryRaw) && retryRaw > 0 ? retryRaw : 5;
      throw new ProblemException(503, {
        code: 'SANAD_UNAVAILABLE',
        title: 'Sanad rate limit reached',
        detail: 'Sanad throttled the summary request. Try again shortly.',
        retry_after_s: retryAfterS,
      });
    }

    if (!response.ok) {
      throw sanadUnavailable(`Sanad answered ${response.status} to the summary batch.`);
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw sanadUnavailable('Sanad returned invalid JSON for the patient summary.');
    }

    return mapBatchResponseToSummary(request.patient_ref, payload);
  }

  private async sendBatch(request: SummaryRequest, token: string): Promise<Response> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/fhir+json',
      Accept: 'application/fhir+json',
      'X-Acting-User': request.acting_user_id,
      'X-Purpose-Of-Use': 'ETREAT',
      'X-Access-Basis': request.access === 'break_glass' ? 'break-glass' : 'consent',
    };
    if (request.reason) {
      // A header value can only hold Latin-1 bytes, so the reason travels percent-encoded
      // (UTF-8). A reason typed in Arabic, or one of the app's presets with a dash, gets there
      // whole instead of failing the request after its audit record is already stored.
      headers['X-Access-Reason'] = encodeURIComponent(request.reason);
    }

    try {
      return await fetch(`${this.config.sanadBaseUrl}/fhir`, {
        method: 'POST',
        headers,
        body: JSON.stringify(buildSummaryBatch(request.patient_ref)),
        signal: AbortSignal.timeout(this.config.sanadTimeoutMs),
      });
    } catch {
      throw sanadUnavailable('Sanad did not answer in time.');
    }
  }

  /**
   * Break-glass and audit calls this when a case is handed over, with Vitals
   * ingest's transaction (`tx`).
   * STUB: nothing is kept yet, so nothing to wipe. Feature 2: delete the case's
   * cached summaries with `tx`, then tell Sanad the lease can end ($hand-over)
   * without waiting for the answer. If that call fails, only log it: nothing
   * renews the lease any more, so it ends within 5 minutes anyway.
   */
  async handOver(_tx: Queryable, incidentId: string): Promise<void> {
    this.logger.log(`(stub) case ${incidentId} handed over; no summary kept, nothing to wipe`);
  }
}
