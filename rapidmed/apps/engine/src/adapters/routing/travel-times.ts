import type { LatLon } from '@rapidmed/contracts';
import { distanceMetres } from '../../platform/geo.js';
import { type BreakerState, CircuitBreaker } from './circuit-breaker.js';
import { type OriginCell, toCell } from './geo-cell.js';
import { describeFailure, type FetchLike, fetchTravelSeconds, type RoutesMethod } from './routes-api.js';
import { TravelTimeCache } from './travel-time-cache.js';
import type { TravelTime, TravelTimePort, TravelTimeRequest } from './travel-time.port.js';

/** Assumed city speed for the straight-line fallback, about 40 km/h (ADR-004 (e)). */
export const FALLBACK_SPEED_M_PER_S = 11;

/** The straight-line fallback: distance at the assumed city speed, in seconds. */
export function straightLineSeconds(from: LatLon, to: LatLon): number {
  return Math.round(distanceMetres(from, to) / FALLBACK_SPEED_M_PER_S);
}

export interface QuotaGuard {
  /** Counts `elements` against this month's share of the plan; false when that would pass it. */
  take(elements: number): Promise<boolean>;
}

export interface RoutingSettings {
  baseUrl: string;
  apiKey: string | null;
  /** How to ask the provider: one route-matrix call (default) or one computeRoutes call per hospital. */
  method?: RoutesMethod;
  timeoutMs: number;
  breakerFailures: number;
  probeMs: number;
  cacheFreshMs: number;
  cacheMaxAgeMs: number;
}

export interface RoutingDeps {
  settings: RoutingSettings;
  quota: QuotaGuard;
  fetch?: FetchLike;
  now?: () => number;
  /** Runs `task` once after `ms` and returns a function that cancels it. */
  schedule?: (task: () => void, ms: number) => () => void;
  log?: (message: string) => void;
}

type Destination = TravelTimeRequest['destinations'][number];

/**
 * Travel times with every ADR-004 tactic, kept free of NestJS so unit tests can
 * drive it with a fake provider and a fake clock (RoutingAdapter wraps it):
 *
 * 1. The origin is rounded to its 1 km cell; only the cell's middle is sent.
 * 2. A cached time up to 5 min old is used as is.
 * 3. Otherwise one call for the rest (a route matrix, or one computeRoutes request
 *    per hospital sent together), if the breaker is closed and the quota allows it,
 *    with a 1.5 s time-out. With computeRoutes, each hospital that answers in time
 *    keeps its live time even if another one is late.
 * 4. Whatever is still missing gets a cached time up to 30 min old, else a
 *    straight-line estimate, both labelled "estimated". So an answer always comes.
 * 5. Three failures in a row (no hospital answered) open the breaker; then a probe
 *    every 30 s, and the first answer closes it. Every failure is logged with its
 *    reason, so a list of estimates can always be explained.
 */
export class TravelTimes implements TravelTimePort {
  readonly breaker: CircuitBreaker;
  readonly cache: TravelTimeCache;
  /** Calls made to the provider, probes included (for tests and logs). */
  providerCalls = 0;
  private probeTarget: { cell: OriginCell; destination: Destination } | null = null;
  private cancelProbe: (() => void) | null = null;
  private stopped = false;
  private readonly fetchFn: FetchLike;
  private readonly now: () => number;
  private readonly schedule: (task: () => void, ms: number) => () => void;
  private readonly log: (message: string) => void;

  constructor(private readonly deps: RoutingDeps) {
    this.fetchFn = deps.fetch ?? ((url, init) => fetch(url, init));
    this.now = deps.now ?? Date.now;
    this.schedule = deps.schedule ?? defaultSchedule;
    this.log = deps.log ?? (() => undefined);
    this.breaker = new CircuitBreaker(deps.settings.breakerFailures, this.now);
    this.cache = new TravelTimeCache(deps.settings.cacheFreshMs, deps.settings.cacheMaxAgeMs, this.now);
  }

  get breakerState(): BreakerState {
    return this.breaker.state;
  }

  async travelTimes(request: TravelTimeRequest): Promise<TravelTime[]> {
    const cell = toCell(request.origin);
    const live = new Map<string, number>();
    const toAsk: Destination[] = [];
    for (const destination of request.destinations) {
      const fresh = this.cache.fresh(cell.key, destination.hospital_id);
      if (fresh !== null) live.set(destination.hospital_id, fresh);
      else toAsk.push(destination);
    }

    if (toAsk.length > 0 && !request.cacheOnly && this.breaker.allowsCalls() && (await this.deps.quota.take(toAsk.length))) {
      const answer = await this.ask(cell, toAsk);
      answer?.forEach((seconds, index) => {
        const destination = toAsk[index]!;
        if (seconds === null) return;
        this.cache.put(cell.key, destination.hospital_id, seconds);
        live.set(destination.hospital_id, seconds);
      });
    }

    return request.destinations.map((destination) => {
      const seconds = live.get(destination.hospital_id);
      if (seconds !== undefined) return { hospital_id: destination.hospital_id, travel_time_s: seconds, estimated: false };
      const cached = this.cache.usable(cell.key, destination.hospital_id);
      return {
        hospital_id: destination.hospital_id,
        travel_time_s: cached ?? straightLineSeconds(request.origin, destination.location),
        estimated: true,
      };
    });
  }

  /** Stops the probe timer (at shutdown). */
  stop(): void {
    this.stopped = true;
    this.cancelProbe?.();
    this.cancelProbe = null;
  }

  /** One probe call while the breaker is open. Public so tests can run it at once. */
  async probe(): Promise<void> {
    this.cancelProbe = null;
    if (this.stopped || this.breaker.allowsCalls() || !this.probeTarget) return;
    const { cell, destination } = this.probeTarget;
    if (!(await this.deps.quota.take(1))) return this.scheduleProbe();
    try {
      const [seconds] = await this.call(cell, [destination]);
      if (seconds !== null && seconds !== undefined) this.cache.put(cell.key, destination.hospital_id, seconds);
      this.breaker.recordSuccess();
      this.log('The maps provider answered the probe: circuit breaker closed, live travel times again');
    } catch {
      this.scheduleProbe();
    }
  }

  private async ask(cell: OriginCell, destinations: Destination[]): Promise<Array<number | null> | null> {
    try {
      const answer = await this.call(cell, destinations);
      this.breaker.recordSuccess();
      return answer;
    } catch (error) {
      this.probeTarget = { cell, destination: destinations[0]! };
      const reason = describeFailure(error, this.deps.settings.timeoutMs);
      if (this.breaker.recordFailure()) {
        this.log(
          `The maps provider failed ${this.deps.settings.breakerFailures} times in a row (last: ${reason}): circuit breaker open, ` +
            `using cached and straight-line estimates; probing every ${Math.round(this.deps.settings.probeMs / 1000)} s`,
        );
        this.scheduleProbe();
      } else {
        this.log(`The maps provider gave no travel times (${reason}): these ${destinations.length} are cached or straight-line estimates`);
      }
      return null;
    }
  }

  private call(cell: OriginCell, destinations: Destination[]): Promise<Array<number | null>> {
    this.providerCalls += 1;
    const { baseUrl, apiKey, timeoutMs } = this.deps.settings;
    return fetchTravelSeconds(
      this.deps.settings.method ?? 'matrix',
      this.fetchFn,
      {
        baseUrl,
        apiKey,
        timeoutMs,
        onMissed: (missed, asked, firstError) =>
          this.log(
            `The maps provider answered ${asked - missed} of ${asked} hospitals in time; ` +
              `${missed} got no answer (${describeFailure(firstError, timeoutMs)}) and use estimates`,
          ),
      },
      cell.center,
      destinations.map((destination) => destination.location),
    );
  }

  private scheduleProbe(): void {
    if (this.stopped) return;
    this.cancelProbe?.();
    this.cancelProbe = this.schedule(() => void this.probe(), this.deps.settings.probeMs);
  }
}

function defaultSchedule(task: () => void, ms: number): () => void {
  const timer = setTimeout(task, ms);
  timer.unref();
  return () => clearTimeout(timer);
}
