import type { LatLon } from '@rapidmed/contracts';

/**
 * TravelTimePort (SAD Table 12): how Ranking asks for travel times without
 * knowing which maps provider answers. Only coordinates cross this port (C8).
 */
export interface TravelTimeRequest {
  origin: LatLon;
  destinations: Array<{ hospital_id: string; location: LatLon }>;
  /**
   * Answer from cached times and straight-line estimates only, never calling the
   * provider. For quick answers inside a reservation: the arrival time of a hold
   * and the next-best hospital on 409 (ADR-002, Dynamic view 2).
   */
  cacheOnly?: boolean;
}

export interface TravelTime {
  hospital_id: string;
  travel_time_s: number;
  /** True for a cached or straight-line estimate instead of a live answer. */
  estimated: boolean;
}

export interface TravelTimePort {
  travelTimes(request: TravelTimeRequest): Promise<TravelTime[]>;
}

/** Inject with @Inject(TRAVEL_TIME_PORT). */
export const TRAVEL_TIME_PORT = Symbol('TravelTimePort');
