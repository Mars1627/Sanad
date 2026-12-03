import { Inject, Injectable } from '@nestjs/common';
import type { DestinationsRequest, DestinationsResponse, RankedHospital } from '@rapidmed/contracts';
import { TRAVEL_TIME_PORT, type TravelTimePort } from '../../adapters/routing/index.js';
import { ReservationApi } from '../reservation/index.js';

/**
 * Ranking (owner: Ziad).
 *
 * STUB: ranks every hospital with a free bed by travel time only.
 * Feature 1 replaces it: keep the nearest 8 hospitals with free beds, round the
 * origin to a 1 km cell, rank by free beds and travel time, and answer within 3 s
 * even with the maps service down (ADR-004, QAS-2, QAS-3).
 */
@Injectable()
export class RankingService {
  constructor(
    private readonly reservations: ReservationApi,
    @Inject(TRAVEL_TIME_PORT) private readonly travelTimes: TravelTimePort,
  ) {}

  async rank(request: DestinationsRequest): Promise<DestinationsResponse> {
    const candidates = await this.reservations.hospitalsWithFreeBeds(request.bed_type);
    const times = await this.travelTimes.travelTimes({
      origin: request.location,
      destinations: candidates.map((c) => ({ hospital_id: c.hospital_id, location: c.location })),
    });
    const hospitals: RankedHospital[] = candidates
      .map((candidate) => {
        const time = times.find((t) => t.hospital_id === candidate.hospital_id);
        return {
          hospital_id: candidate.hospital_id,
          name: candidate.name,
          free_beds: candidate.free_beds,
          travel_time_s: time?.travel_time_s ?? 0,
          estimated: time?.estimated ?? true,
          capacity_updated_at: candidate.capacity_updated_at,
        };
      })
      .sort((a, b) => a.travel_time_s - b.travel_time_s)
      .slice(0, 3);
    return { estimated: hospitals.some((h) => h.estimated), hospitals };
  }
}
