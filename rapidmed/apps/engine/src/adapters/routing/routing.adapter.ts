import { Injectable } from '@nestjs/common';
import type { LatLon } from '@rapidmed/contracts';
import type { TravelTime, TravelTimePort, TravelTimeRequest } from './travel-time.port.js';

/**
 * Routing adapter (owner: Ziad).
 *
 * STUB: answers a straight-line estimate without calling anyone.
 * Feature 1 replaces it: call the fake maps service at ROUTES_BASE_URL with a
 * 1.5 s timeout, a circuit breaker (3 failures, probe every 30 s), a 30 min cache
 * and a quota guard, and fall back to this estimate (ADR-004, QAS-2).
 */
@Injectable()
export class RoutingAdapter implements TravelTimePort {
  async travelTimes(request: TravelTimeRequest): Promise<TravelTime[]> {
    return request.destinations.map((destination) => ({
      hospital_id: destination.hospital_id,
      travel_time_s: straightLineSeconds(request.origin, destination.location),
      estimated: true,
    }));
  }
}

/** Straight-line distance at about 40 km/h, the fallback estimate. */
export function straightLineSeconds(from: LatLon, to: LatLon): number {
  const earthRadiusM = 6_371_000;
  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRad(to.lat - from.lat);
  const dLon = toRad(to.lon - from.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(from.lat)) * Math.cos(toRad(to.lat)) * Math.sin(dLon / 2) ** 2;
  const metres = 2 * earthRadiusM * Math.asin(Math.sqrt(h));
  return Math.round(metres / 11);
}
