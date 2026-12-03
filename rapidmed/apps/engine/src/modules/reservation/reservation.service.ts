import { Injectable } from '@nestjs/common';
import type {
  BedCapacity,
  BedType,
  CreateReservationRequest,
  HospitalCapacity,
  HospitalSummary,
  LatLon,
  Reservation,
} from '@rapidmed/contracts';
import { Database } from '../../platform/db/database.js';
import { problems } from '../../platform/http/problem.js';
import { NotificationApi } from '../notification/index.js';
import { DEMO_HOSPITALS } from './demo-hospitals.js';

interface StoredHospital {
  hospital_id: string;
  name: string;
  location: LatLon;
  beds: Map<BedType, BedCapacity>;
}

interface StoredReservation extends Reservation {
  created_at: Date;
}

/** Until Feature 1 computes it from travel times, every patient "arrives" this long after the hold. */
const STUB_TRAVEL_MS = 12 * 60 * 1000;

/**
 * Reservation (owner: Ziad).
 *
 * STUB: keeps hospitals and holds in memory, with no row lock and no free-bed
 * check, so a restart forgets them. Feature 1 replaces it with the reservation
 * schema and one atomic SQL update per hold (held < available, unique
 * Idempotency-Key; ADR-002, QAS-4), writing reservation.changed in the same transaction.
 */
@Injectable()
export class ReservationService {
  private readonly hospitals = new Map<string, StoredHospital>();
  private readonly reservations = new Map<string, StoredReservation>();
  private readonly byIdempotencyKey = new Map<string, string>();

  constructor(
    private readonly db: Database,
    private readonly notifications: NotificationApi,
  ) {
    for (const hospital of DEMO_HOSPITALS) {
      const beds = new Map<BedType, BedCapacity>();
      for (const [bedType, available] of Object.entries(hospital.available) as Array<[BedType, number]>) {
        beds.set(bedType, { bed_type: bedType, available, held: 0, updated_at: null, updated_by: null });
      }
      this.hospitals.set(hospital.hospital_id, { ...hospital, beds });
    }
  }

  listHospitals(): HospitalSummary[] {
    return [...this.hospitals.values()].map((h) => ({
      hospital_id: h.hospital_id,
      name: h.name,
      location: h.location,
      beds: [...h.beds.values()],
    }));
  }

  capacity(hospitalId: string): HospitalCapacity {
    const hospital = this.requireHospital(hospitalId);
    const beds = [...hospital.beds.values()];
    return {
      hospital_id: hospital.hospital_id,
      name: hospital.name,
      beds,
      over_committed: beds.some((b) => b.available < b.held),
    };
  }

  async updateCapacity(hospitalId: string, bedType: BedType, available: number, userId: string): Promise<HospitalCapacity> {
    const hospital = this.requireHospital(hospitalId);
    const beds = hospital.beds.get(bedType)!;
    hospital.beds.set(bedType, { ...beds, available, updated_at: new Date().toISOString(), updated_by: userId });
    await this.notifications.enqueue(this.db, {
      type: 'capacity.changed',
      subject_id: hospitalId,
      data: { hospital_id: hospitalId },
    });
    return this.capacity(hospitalId);
  }

  async hold(request: CreateReservationRequest, idempotencyKey: string): Promise<Reservation> {
    const earlier = this.byIdempotencyKey.get(idempotencyKey);
    if (earlier) return this.publicView(this.reservations.get(earlier)!);

    const hospital = this.requireHospital(request.hospital_id);
    const beds = hospital.beds.get(request.bed_type)!;
    hospital.beds.set(request.bed_type, { ...beds, held: beds.held + 1 });

    const now = new Date();
    const reservation: StoredReservation = {
      reservation_id: `r-${idempotencyKey.slice(0, 8)}`,
      incident_id: request.incident_id,
      hospital_id: request.hospital_id,
      bed_type: request.bed_type,
      status: 'held',
      expires_at: new Date(now.getTime() + 30 * 60 * 1000).toISOString(),
      created_at: now,
    };
    this.reservations.set(reservation.reservation_id, reservation);
    this.byIdempotencyKey.set(idempotencyKey, reservation.reservation_id);

    await this.notifications.enqueue(this.db, {
      type: 'reservation.changed',
      subject_id: reservation.reservation_id,
      data: {
        reservation_id: reservation.reservation_id,
        hospital_id: reservation.hospital_id,
        incident_id: reservation.incident_id,
        status: 'held',
      },
    });
    return this.publicView(reservation);
  }

  async release(reservationId: string): Promise<Reservation> {
    const reservation = this.reservations.get(reservationId);
    if (!reservation) throw problems.notFound(`No reservation ${reservationId}.`);
    if (reservation.status === 'held') {
      reservation.status = 'released';
      const hospital = this.requireHospital(reservation.hospital_id);
      const beds = hospital.beds.get(reservation.bed_type)!;
      hospital.beds.set(reservation.bed_type, { ...beds, held: Math.max(0, beds.held - 1) });
      await this.notifications.enqueue(this.db, {
        type: 'reservation.changed',
        subject_id: reservation.reservation_id,
        data: {
          reservation_id: reservation.reservation_id,
          hospital_id: reservation.hospital_id,
          incident_id: reservation.incident_id,
          status: 'released',
        },
      });
    }
    return this.publicView(reservation);
  }

  heldReservations(hospitalId: string): Array<StoredReservation & { eta: string }> {
    return [...this.reservations.values()]
      .filter((r) => r.hospital_id === hospitalId && r.status === 'held')
      .map((r) => ({ ...r, eta: new Date(r.created_at.getTime() + STUB_TRAVEL_MS).toISOString() }));
  }

  private requireHospital(hospitalId: string): StoredHospital {
    const hospital = this.hospitals.get(hospitalId);
    if (!hospital) throw problems.notFound(`No hospital ${hospitalId}.`);
    return hospital;
  }

  private publicView(reservation: StoredReservation): Reservation {
    const { created_at: _createdAt, ...rest } = reservation;
    return rest;
  }
}
