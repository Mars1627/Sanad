import type { LatLon } from '@rapidmed/contracts';

/**
 * Where each case's crew was when they last asked for destinations, for 30
 * minutes, in memory only. A hold or a 409 that carries no position uses it for
 * the arrival time and the next-best hospital ("for the same request", Dynamic view 2).
 */
export class RecentPositions {
  private readonly positions = new Map<string, { at: number; location: LatLon }>();

  constructor(
    private readonly maxAgeMs = 30 * 60_000,
    private readonly maxEntries = 10_000,
    private readonly now: () => number = Date.now,
  ) {}

  remember(incidentId: string, location: LatLon): void {
    this.positions.delete(incidentId);
    this.positions.set(incidentId, { at: this.now(), location });
    if (this.positions.size > this.maxEntries) {
      const oldest = this.positions.keys().next().value;
      if (oldest !== undefined) this.positions.delete(oldest);
    }
  }

  get(incidentId: string): LatLon | undefined {
    const entry = this.positions.get(incidentId);
    if (!entry) return undefined;
    if (this.now() - entry.at > this.maxAgeMs) {
      this.positions.delete(incidentId);
      return undefined;
    }
    return entry.location;
  }
}
