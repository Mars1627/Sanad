import { Injectable } from '@nestjs/common';
import type { BedType, LatLon, ReservationStatus } from '@rapidmed/contracts';
import type { DestinationAdvisor } from './destination-advisor.js';
import { ReservationService } from './reservation.service.js';

/** One patient on the way to a hospital, as Reservation knows it (no patient data, IDs only). */
export interface IncomingReservation {
  reservation_id: string;
  incident_id: string;
  hospital_id: string;
  bed_type: BedType;
  status: ReservationStatus;
  /** Expected arrival time, ISO-8601. */
  eta: string;
  eta_estimated: boolean;
}

/** A hospital with free beds of one type, for Ranking. */
export interface HospitalWithBeds {
  hospital_id: string;
  name: string;
  location: LatLon;
  free_beds: number;
  capacity_updated_at: string | null;
}

/**
 * What other modules may ask of Reservation (exported from index.ts).
 * Owner: Omar (Feature 1). The signatures are the ones the stub had, so callers did not change.
 */
@Injectable()
export class ReservationApi {
  constructor(private readonly reservations: ReservationService) {}

  /**
   * Who is coming to this hospital, and when (arrow 1 in "How our code fits together").
   * Vitals ingest uses it for the hospital's incoming list (US-07).
   */
  async whoIsComing(hospitalId: string): Promise<IncomingReservation[]> {
    return (await this.reservations.heldAt(hospitalId)).map((hold) => ({
      reservation_id: hold.reservation_id,
      incident_id: hold.incident_id,
      hospital_id: hold.hospital_id,
      bed_type: hold.bed_type,
      status: hold.status!,
      eta: hold.eta!.toISOString(),
      eta_estimated: hold.eta_estimated,
    }));
  }

  /** Active hospitals with at least one free bed of this type. Ranking uses it (US-03). */
  async hospitalsWithFreeBeds(bedType: BedType): Promise<HospitalWithBeds[]> {
    return (await this.reservations.withFreeBeds(bedType)).map((hospital) => ({
      hospital_id: hospital.hospital_id,
      name: hospital.name,
      location: { lat: hospital.lat, lon: hospital.lon },
      free_beds: hospital.free_beds,
      capacity_updated_at: hospital.updated_at?.toISOString() ?? null,
    }));
  }

  /** Ranking registers itself here at start, for arrival times and the next-best hospital. */
  useAdvisor(advisor: DestinationAdvisor): void {
    this.reservations.useAdvisor(advisor);
  }
}
