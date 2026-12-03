export type BreakerState = 'closed' | 'open';

/**
 * Circuit breaker in front of the maps provider (ADR-004 (d)).
 *
 * Closed: requests call the provider. After `failureLimit` failed calls in a row
 * it opens. Open: requests do not call the provider at all, so none of them waits
 * (QAS-2); the adapter makes one probe call on a timer, and the first success
 * closes the breaker again.
 */
export class CircuitBreaker {
  private failuresInARow = 0;
  private openedAt: number | null = null;

  constructor(
    private readonly failureLimit: number,
    private readonly now: () => number = Date.now,
  ) {}

  get state(): BreakerState {
    return this.openedAt === null ? 'closed' : 'open';
  }

  /** When it opened (epoch ms), or null while closed. */
  get openSince(): number | null {
    return this.openedAt;
  }

  /** May a request call the provider now? */
  allowsCalls(): boolean {
    return this.openedAt === null;
  }

  /** The provider answered (a request or a probe): close, and forget earlier failures. */
  recordSuccess(): void {
    this.failuresInARow = 0;
    this.openedAt = null;
  }

  /** A call failed or timed out. Returns true when this failure opened the breaker. */
  recordFailure(): boolean {
    this.failuresInARow += 1;
    if (this.openedAt === null && this.failuresInARow >= this.failureLimit) {
      this.openedAt = this.now();
      return true;
    }
    return false;
  }
}
