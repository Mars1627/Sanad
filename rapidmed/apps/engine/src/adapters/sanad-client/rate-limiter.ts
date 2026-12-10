import { ProblemException } from '../../platform/http/problem.js';

export type AccessPriority = 'consent' | 'break_glass';

export interface RateLimiterOptions {
  /** Maximum total calls allowed in one rolling window (default 60). */
  limit?: number;
  /** Slots out of `limit` reserved exclusively for break-glass (default 3). */
  breakGlassSlots?: number;
  /** Rolling window duration in milliseconds (default 60_000). */
  windowMs?: number;
  /** Maximum time a queued caller may wait before failing with 503 (default 60_000). */
  maxWaitMs?: number;
  /** Maximum total callers allowed to wait in the queue at once (default 60). */
  maxWaiting?: number;
  /** Injectable clock for deterministic tests (default Date.now). */
  now?: () => number;
}

interface Waiter {
  priority: AccessPriority;
  resolve: () => void;
  reject: (err: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Sliding-window priority rate limiter for outbound Sanad FHIR calls (ADR-005, QAS-6).
 *
 * - Keeps total calls within `limit` per rolling `windowMs`.
 * - Consent calls may start only while fewer than `limit - breakGlassSlots` (57) are in the window.
 * - Break-glass calls may use all `limit` (60) slots and jump ahead of waiting consent calls.
 * - Bounded wait queue (`maxWaiting`, `maxWaitMs`) fails fast with 503 SANAD_UNAVAILABLE + retry_after_s.
 */
export class SanadRateLimiter {
  private readonly limit: number;
  private readonly consentLimit: number;
  private readonly windowMs: number;
  private readonly maxWaitMs: number;
  private readonly maxWaiting: number;
  private readonly now: () => number;

  private readonly startedAt: number[] = [];
  private readonly breakGlassQueue: Waiter[] = [];
  private readonly consentQueue: Waiter[] = [];
  private drainTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: RateLimiterOptions = {}) {
    this.limit = Math.max(1, options.limit ?? 60);
    const reserved = Math.max(0, Math.min(options.breakGlassSlots ?? 3, this.limit));
    this.consentLimit = Math.max(0, this.limit - reserved);
    this.windowMs = Math.max(1, options.windowMs ?? 60_000);
    this.maxWaitMs = Math.max(1, options.maxWaitMs ?? 60_000);
    this.maxWaiting = Math.max(0, options.maxWaiting ?? 60);
    this.now = options.now ?? Date.now;
  }

  /** Wait for an outbound Sanad slot, or fail fast with 503 SANAD_UNAVAILABLE + retry_after_s. */
  acquire(priority: AccessPriority): Promise<void> {
    this.prune();

    if (this.canStartNow(priority)) {
      this.startedAt.push(this.now());
      return Promise.resolve();
    }

    if (this.waitingCount >= this.maxWaiting) {
      return Promise.reject(this.unavailable('Too many summary requests are waiting for Sanad.'));
    }

    return new Promise<void>((resolve, reject) => {
      const queue = priority === 'break_glass' ? this.breakGlassQueue : this.consentQueue;
      const waiter: Waiter = {
        priority,
        resolve,
        reject,
        timer: setTimeout(() => {
          // Give any slot that freed at this exact millisecond first chance before timing out.
          this.drain();
          const idx = queue.indexOf(waiter);
          if (idx === -1) return;
          queue.splice(idx, 1);
          this.scheduleDrain();
          reject(this.unavailable('Timed out waiting for a Sanad rate-limit slot.'));
        }, this.maxWaitMs),
      };
      waiter.timer.unref?.();
      queue.push(waiter);
      this.scheduleDrain();
    });
  }

  get waitingCount(): number {
    return this.breakGlassQueue.length + this.consentQueue.length;
  }

  /** Clear timers and reject any waiting callers (used on shutdown). */
  destroy(): void {
    if (this.drainTimer) {
      clearTimeout(this.drainTimer);
      this.drainTimer = null;
    }
    for (const queue of [this.breakGlassQueue, this.consentQueue]) {
      while (queue.length > 0) {
        const waiter = queue.shift()!;
        clearTimeout(waiter.timer);
        waiter.reject(this.unavailable('Engine is shutting down.'));
      }
    }
  }

  private prune(): void {
    const cutoff = this.now() - this.windowMs;
    while (this.startedAt.length > 0 && this.startedAt[0]! <= cutoff) {
      this.startedAt.shift();
    }
  }

  private canStartNow(priority: AccessPriority): boolean {
    if (priority === 'break_glass') {
      return this.breakGlassQueue.length === 0 && this.startedAt.length < this.limit;
    }
    return (
      this.breakGlassQueue.length === 0 &&
      this.consentQueue.length === 0 &&
      this.startedAt.length < this.consentLimit
    );
  }

  private drain(): void {
    if (this.drainTimer) {
      clearTimeout(this.drainTimer);
      this.drainTimer = null;
    }
    this.prune();

    // Break-glass waiters always go first, up to the full limit (60).
    while (this.breakGlassQueue.length > 0 && this.startedAt.length < this.limit) {
      const waiter = this.breakGlassQueue.shift()!;
      clearTimeout(waiter.timer);
      this.startedAt.push(this.now());
      waiter.resolve();
    }

    // Consent waiters go only while under the consent ceiling (57) and no break-glass is waiting.
    while (
      this.breakGlassQueue.length === 0 &&
      this.consentQueue.length > 0 &&
      this.startedAt.length < this.consentLimit
    ) {
      const waiter = this.consentQueue.shift()!;
      clearTimeout(waiter.timer);
      this.startedAt.push(this.now());
      waiter.resolve();
    }

    this.scheduleDrain();
  }

  private scheduleDrain(): void {
    if (this.drainTimer) {
      clearTimeout(this.drainTimer);
      this.drainTimer = null;
    }
    if (this.waitingCount === 0 || this.startedAt.length === 0) return;

    const waitMs = Math.max(1, this.startedAt[0]! + this.windowMs - this.now());
    this.drainTimer = setTimeout(() => this.drain(), waitMs);
    this.drainTimer.unref?.();
  }

  private retryAfterSeconds(): number {
    this.prune();
    if (this.startedAt.length === 0) return 1;
    const msLeft = this.startedAt[0]! + this.windowMs - this.now();
    return Math.max(1, Math.ceil(msLeft / 1000));
  }

  private unavailable(detail: string): ProblemException {
    return new ProblemException(503, {
      code: 'SANAD_UNAVAILABLE',
      title: 'Sanad is busy right now',
      detail,
      retry_after_s: this.retryAfterSeconds(),
    });
  }
}
