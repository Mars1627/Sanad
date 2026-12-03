interface Entry {
  seconds: number;
  at: number;
}

/**
 * Travel times by origin cell and hospital, kept in memory only (ADR-004 (b)).
 *
 * A time up to `freshMs` old (5 min) is used instead of asking the provider, as a
 * live answer. An older one is kept until `maxAgeMs` (30 min), for the fallback
 * only, and is then labelled "estimated". The oldest entries go first when full.
 */
export class TravelTimeCache {
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly freshMs: number,
    private readonly maxAgeMs: number,
    private readonly now: () => number = Date.now,
    private readonly maxEntries = 50_000,
  ) {}

  put(cellKey: string, hospitalId: string, seconds: number): void {
    const key = `${cellKey}|${hospitalId}`;
    // Insertion order is age order, so the first key is always the oldest.
    this.entries.delete(key);
    this.entries.set(key, { seconds, at: this.now() });
    if (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
  }

  /** A time young enough to skip the provider, or null. */
  fresh(cellKey: string, hospitalId: string): number | null {
    const entry = this.entries.get(`${cellKey}|${hospitalId}`);
    return entry && this.now() - entry.at <= this.freshMs ? entry.seconds : null;
  }

  /** Any time up to the maximum age, for the fallback, or null. */
  usable(cellKey: string, hospitalId: string): number | null {
    const key = `${cellKey}|${hospitalId}`;
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (this.now() - entry.at > this.maxAgeMs) {
      this.entries.delete(key);
      return null;
    }
    return entry.seconds;
  }

  get size(): number {
    return this.entries.size;
  }
}
