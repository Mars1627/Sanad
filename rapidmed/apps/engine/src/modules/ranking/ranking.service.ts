import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { BedType, DestinationsRequest, DestinationsResponse, LatLon, RankedHospital } from '@rapidmed/contracts';
import { TRAVEL_TIME_PORT, type TravelTimePort } from '../../adapters/routing/index.js';
import { type DestinationAdvisor, ReservationApi, type TravelEstimate } from '../reservation/index.js';
import { nearestByStraightLine, rankHospitals, TOP } from './ranking-rules.js';
import { RecentPositions } from './recent-positions.js';

/**
 * Ranking (owner: Omar, Feature 1; SAD Table 7). US-03, ASR-4, QAS-2, QAS-3.
 *
 * Takes the hospitals with a free bed of the type needed (Reservation), keeps the
 * nearest 8 by straight line, asks the routing adapter for travel times, and
 * returns the top three. The adapter always answers within its time-out, with
 * estimates when the maps provider is down, so a ranking always comes back.
 * It also serves Reservation as its DestinationAdvisor (arrival times and the
 * next-best hospital on 409), using cached travel times only.
 */
@Injectable()
export class RankingService implements DestinationAdvisor, OnModuleInit {
  private readonly positions = new RecentPositions();

  constructor(
    private readonly reservations: ReservationApi,
    @Inject(TRAVEL_TIME_PORT) private readonly travelTimes: TravelTimePort,
  ) {}

  onModuleInit(): void {
    this.reservations.useAdvisor(this);
  }

  async rank(request: DestinationsRequest): Promise<DestinationsResponse> {
    this.positions.remember(request.incident_id, request.location);
    const hospitals = (await this.ranked(request.location, request.bed_type, null, false)).slice(0, TOP);
    return { estimated: hospitals.some((hospital) => hospital.estimated), hospitals };
  }

  async travelTime(
    incidentId: string,
    from: LatLon | undefined,
    hospital: { hospital_id: string; location: LatLon },
  ): Promise<TravelEstimate | null> {
    const origin = from ?? this.positions.get(incidentId);
    if (!origin) return null;
    const [time] = await this.travelTimes.travelTimes({ origin, destinations: [hospital], cacheOnly: true });
    return time ? { travel_time_s: time.travel_time_s, estimated: time.estimated } : null;
  }

  async nextBest(incidentId: string, from: LatLon | undefined, bedType: BedType, excludeHospitalId: string): Promise<RankedHospital | null> {
    const origin = from ?? this.positions.get(incidentId);
    if (!origin) return null;
    const [best] = await this.ranked(origin, bedType, excludeHospitalId, true);
    return best ?? null;
  }

  private async ranked(origin: LatLon, bedType: BedType, excludeHospitalId: string | null, cacheOnly: boolean): Promise<RankedHospital[]> {
    const withBeds = (await this.reservations.hospitalsWithFreeBeds(bedType)).filter((h) => h.hospital_id !== excludeHospitalId);
    const nearest = nearestByStraightLine(origin, withBeds);
    if (nearest.length === 0) return [];
    const times = await this.travelTimes.travelTimes({
      origin,
      destinations: nearest.map((hospital) => ({ hospital_id: hospital.hospital_id, location: hospital.location })),
      cacheOnly,
    });
    return rankHospitals(nearest, times);
  }
}
