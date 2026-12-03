import type { BedType, LatLon, RankedHospital } from '@rapidmed/contracts';

export interface TravelEstimate {
  travel_time_s: number;
  /** True for a cached or straight-line estimate. */
  estimated: boolean;
}

/**
 * What Reservation needs from Ranking. It is defined here, on Reservation's side,
 * because Ranking already uses Reservation: Ranking implements it and registers
 * itself with ReservationApi.useAdvisor() at start, so the two modules never
 * import each other in a circle (rule 1, dependency inversion).
 */
export interface DestinationAdvisor {
  /**
   * The crew's travel time to this hospital, from `from`, or else from where they
   * were at this case's last POST /destinations. Cached times only, so a hold never
   * waits for the maps provider. Null when no position is known.
   */
  travelTime(incidentId: string, from: LatLon | undefined, hospital: { hospital_id: string; location: LatLon }): Promise<TravelEstimate | null>;

  /**
   * The best other hospital with a free bed of this type, for 409 NO_BED
   * (Dynamic view 2: one more in-process ranking on cached travel times).
   * Null when no other hospital has one, or no position is known.
   */
  nextBest(incidentId: string, from: LatLon | undefined, bedType: BedType, excludeHospitalId: string): Promise<RankedHospital | null>;
}
