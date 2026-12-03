import { Injectable } from '@nestjs/common';
import type { BedType, LatLon, ReservationStatus } from '@rapidmed/contracts';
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
 * Owner: Ziad. Keep these signatures when the stub becomes real, so callers do not change.
 */
@Injectable()
export class ReservationApi {
  constructor(private readonly reservations: ReservationService) {}

  /**
   * Who is coming to this hospital, and when (arrow 1 in "How our code fits together").
   * Vitals ingest uses it for the hospital's incoming list (US-07).
   */
  async whoIsComing(hospitalId: string): Promise<IncomingReservation[]> {
    return this.reservations.heldReservations(hospitalId).map((r) => ({
      reservation_id: r.reservation_id,
      incident_id: r.incident_id,
      hospital_id: r.hospital_id,
      bed_type: r.bed_type,
      status: r.status,
      eta: r.eta,
      eta_estimated: true,
    }));
  }

  /** Hospitals with at least one free bed of this type. Ranking uses it (US-03). */
  async hospitalsWithFreeBeds(bedType: BedType): Promise<HospitalWithBeds[]> {
    return this.reservations
      .listHospitals()
      .map((hospital) => {
        const beds = hospital.beds.find((b) => b.bed_type === bedType);
        return {
          hospital_id: hospital.hospital_id,
          name: hospital.name,
          location: hospital.location,
          free_beds: beds ? Math.max(0, beds.available - beds.held) : 0,
          capacity_updated_at: beds?.updated_at ?? null,
        };
      })
      .filter((hospital) => hospital.free_beds > 0);
  }
}
