import { randomBytes } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  type BedCapacity,
  BedType,
  type CreateReservationRequest,
  type HospitalCapacity,
  type HospitalSummary,
  type RankedHospital,
  type Reservation,
  type ReservationStatus,
} from '@rapidmed/contracts';
import { APP_CONFIG, type AppConfig } from '../../platform/config.js';
import { Database, type Queryable } from '../../platform/db/database.js';
import { problems } from '../../platform/http/problem.js';
import { NotificationApi } from '../notification/index.js';
import type { DestinationAdvisor, TravelEstimate } from './destination-advisor.js';
import { type CapacityRow, type HospitalRow, ReservationRepository, type ReservationRow } from './reservation.repository.js';

/** Who asks: the signed-in paramedic and their ambulance. */
export interface Requester {
  user_id: string;
  ambulance_id: string | null;
}

export type HoldResult = { outcome: 'reserved'; reservation: Reservation } | { outcome: 'no_bed'; hospital_name: string };

/** Arrival time used when nothing tells the engine where the crew is. */
const UNKNOWN_TRAVEL_S = 15 * 60;

const BED_ORDER = BedType.options;

/**
 * Reservation (owner: Omar, Feature 1; SAD Table 7): hospitals, beds and holds.
 *
 * A hold is one transaction (ADR-002, QAS-4): store the request under its
 * Idempotency-Key, take a bed with one conditional UPDATE (held < available), and
 * write reservation.changed to the outbox in the same transaction. A retry with the
 * same key gets the stored outcome, and only one crew can take the last bed.
 * A hold lasts until the expected arrival plus HOLD_GRACE_MS; HoldExpiry then
 * releases it (US-09, R-9).
 */
@Injectable()
export class ReservationService {
  private readonly logger = new Logger('Reservation');
  private advisor: DestinationAdvisor | null = null;

  constructor(
    private readonly db: Database,
    private readonly repository: ReservationRepository,
    private readonly notifications: NotificationApi,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Ranking registers here at start (see DestinationAdvisor). */
  useAdvisor(advisor: DestinationAdvisor): void {
    this.advisor = advisor;
  }

  async listHospitals(): Promise<HospitalSummary[]> {
    const [hospitals, beds] = await Promise.all([this.repository.hospitals(), this.repository.capacities()]);
    return hospitals.map((hospital) => ({
      hospital_id: hospital.hospital_id,
      name: hospital.name,
      location: { lat: hospital.lat, lon: hospital.lon },
      beds: bedsOf(hospital.hospital_id, beds),
    }));
  }

  async capacity(hospitalId: string): Promise<HospitalCapacity> {
    const hospital = await this.requireHospital(hospitalId);
    const beds = bedsOf(hospitalId, await this.repository.capacities([hospitalId]));
    return {
      hospital_id: hospital.hospital_id,
      name: hospital.name,
      beds,
      over_committed: beds.some((bed) => bed.available < bed.held),
    };
  }

  /** The coordinator sets available beds of one type (US-06); everyone watching is told (capacity.changed). */
  async updateCapacity(hospitalId: string, bedType: BedType, available: number, username: string): Promise<HospitalCapacity> {
    const updated = await this.db.transaction(async (tx) => {
      if (!(await this.repository.setAvailable(tx, hospitalId, bedType, available, username))) return false;
      await this.notifications.enqueue(tx, { type: 'capacity.changed', subject_id: hospitalId, data: { hospital_id: hospitalId } });
      return true;
    });
    if (!updated) throw problems.notFound(`No hospital ${hospitalId}.`);
    const capacity = await this.capacity(hospitalId);
    if (capacity.over_committed) {
      // R-9: allowed, but the hospital and dispatch must see it at once (the portal shows it).
      this.logger.warn(`${hospitalId} is over-committed: fewer beds available than held`);
    }
    return capacity;
  }

  /** Holds one bed (US-05, ADR-002). Answers the stored outcome when the key was used before. */
  async hold(request: CreateReservationRequest, idempotencyKey: string, requester: Requester): Promise<HoldResult> {
    // A retry usually finds its first outcome here, without a transaction.
    const earlier = await this.repository.byKey(idempotencyKey);
    if (earlier) return this.replay(earlier, request, requester);

    const hospital = await this.requireHospital(request.hospital_id);
    const travel = await this.travelTime(request, hospital);
    const eta = new Date(Date.now() + travel.travel_time_s * 1000);
    const hold = {
      reservation_id: newReservationId(),
      idempotency_key: idempotencyKey,
      requested_by: requester.user_id,
      ambulance_id: requester.ambulance_id,
      incident_id: request.incident_id,
      hospital_id: request.hospital_id,
      bed_type: request.bed_type,
      eta,
      eta_estimated: travel.estimated,
      expires_at: new Date(eta.getTime() + this.config.holdGraceMs),
    };

    try {
      return await this.db.transaction(async (tx): Promise<HoldResult> => {
        if (!(await this.repository.insertHold(tx, hold))) {
          // The same key arrived twice at once: the other request has finished, so answer its outcome.
          return this.replay((await this.repository.byKey(idempotencyKey, tx))!, request, requester);
        }
        if (await this.repository.takeBed(tx, hold.hospital_id, hold.bed_type)) {
          await this.announce(tx, hold, 'held');
          return { outcome: 'reserved', reservation: toReservation({ ...hold, status: 'held' }) };
        }
        await this.repository.markNoBed(tx, hold.reservation_id);
        return { outcome: 'no_bed', hospital_name: hospital.name };
      });
    } catch (error) {
      // 23503: the hospital has no row for this bed type.
      if ((error as { code?: string }).code === '23503') throw problems.notFound(`${hospital.name} has no ${request.bed_type} beds.`);
      throw error;
    }
  }

  /** For 409 NO_BED: the best other hospital, from Ranking (Dynamic view 2). Never fails the answer. */
  async nextBest(request: CreateReservationRequest): Promise<RankedHospital | null> {
    if (!this.advisor) return null;
    try {
      return await this.advisor.nextBest(request.incident_id, request.location, request.bed_type, request.hospital_id);
    } catch (error) {
      this.logger.error(`Could not find a next-best hospital: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  }

  /** The crew gives the bed back. Safe to retry: a hold that already ended is answered as it is. */
  async release(reservationId: string, requester: Requester): Promise<Reservation> {
    const reservation = await this.repository.byId(reservationId);
    if (!reservation || reservation.outcome !== 'reserved') throw problems.notFound(`No reservation ${reservationId}.`);
    const sameCrew =
      reservation.requested_by === requester.user_id ||
      (reservation.ambulance_id !== null && reservation.ambulance_id === requester.ambulance_id);
    if (!sameCrew) throw problems.forbidden('Only the crew that holds this bed can release it.');

    return this.db.transaction(async (tx) => {
      const ended = await this.repository.endHold(tx, reservationId, 'released');
      if (!ended) return toReservation((await this.repository.byId(reservationId, tx))!);
      await this.repository.giveBack(tx, ended.hospital_id, ended.bed_type, 1);
      await this.announce(tx, ended, 'released');
      return toReservation(ended);
    });
  }

  /** Releases holds whose time is up (US-09, R-9). Returns how many. HoldExpiry calls it on a timer. */
  async expireDue(limit = 100): Promise<number> {
    return this.db.transaction(async (tx) => {
      const expired = await this.repository.expireDue(tx, limit);
      // Give the beds back in one fixed order, so two engines never wait on each other.
      const perBed = new Map<string, { hospital_id: string; bed_type: BedType; count: number }>();
      for (const hold of expired) {
        const key = `${hold.hospital_id}|${hold.bed_type}`;
        const entry = perBed.get(key) ?? { hospital_id: hold.hospital_id, bed_type: hold.bed_type, count: 0 };
        entry.count += 1;
        perBed.set(key, entry);
      }
      for (const key of [...perBed.keys()].sort()) {
        const { hospital_id, bed_type, count } = perBed.get(key)!;
        await this.repository.giveBack(tx, hospital_id, bed_type, count);
      }
      for (const hold of expired) await this.announce(tx, hold, 'expired');
      return expired.length;
    });
  }

  /** Active holds at one hospital, soonest arrival first. */
  heldAt(hospitalId: string): Promise<ReservationRow[]> {
    return this.repository.heldAt(hospitalId);
  }

  withFreeBeds(bedType: BedType): ReturnType<ReservationRepository['withFreeBeds']> {
    return this.repository.withFreeBeds(bedType);
  }

  private async replay(earlier: ReservationRow, request: CreateReservationRequest, requester: Requester): Promise<HoldResult> {
    const same =
      earlier.requested_by === requester.user_id &&
      earlier.incident_id === request.incident_id &&
      earlier.hospital_id === request.hospital_id &&
      earlier.bed_type === request.bed_type;
    if (!same) {
      throw problems.validation([
        { path: 'Idempotency-Key', message: 'This key was already used for a different request. Send a new key.' },
      ]);
    }
    if (earlier.outcome === 'reserved') return { outcome: 'reserved', reservation: toReservation(earlier) };
    const hospital = await this.repository.hospital(earlier.hospital_id);
    return { outcome: 'no_bed', hospital_name: hospital?.name ?? earlier.hospital_id };
  }

  private async travelTime(request: CreateReservationRequest, hospital: HospitalRow): Promise<TravelEstimate> {
    try {
      const estimate = await this.advisor?.travelTime(request.incident_id, request.location, {
        hospital_id: hospital.hospital_id,
        location: { lat: hospital.lat, lon: hospital.lon },
      });
      if (estimate) return estimate;
    } catch (error) {
      this.logger.error(`Could not estimate the arrival time: ${error instanceof Error ? error.message : String(error)}`);
    }
    return { travel_time_s: UNKNOWN_TRAVEL_S, estimated: true };
  }

  private async requireHospital(hospitalId: string): Promise<HospitalRow> {
    const hospital = await this.repository.hospital(hospitalId);
    if (!hospital) throw problems.notFound(`No hospital ${hospitalId}.`);
    return hospital;
  }

  /** reservation.changed: IDs only (C8); the portal reloads its incoming list and beds. */
  private announce(
    tx: Queryable,
    hold: Pick<ReservationRow, 'reservation_id' | 'hospital_id' | 'incident_id'>,
    status: ReservationStatus,
  ): Promise<void> {
    return this.notifications.enqueue(tx, {
      type: 'reservation.changed',
      subject_id: hold.reservation_id,
      data: { reservation_id: hold.reservation_id, hospital_id: hold.hospital_id, incident_id: hold.incident_id, status },
    });
  }
}

/** For example r-3f9a0c12b7d4: short enough to read out over the radio. */
function newReservationId(): string {
  return `r-${randomBytes(6).toString('hex')}`;
}

function toReservation(row: Pick<ReservationRow, 'reservation_id' | 'incident_id' | 'hospital_id' | 'bed_type' | 'status' | 'expires_at'>): Reservation {
  return {
    reservation_id: row.reservation_id,
    incident_id: row.incident_id,
    hospital_id: row.hospital_id,
    bed_type: row.bed_type,
    status: row.status!,
    expires_at: row.expires_at!.toISOString(),
  };
}

function bedsOf(hospitalId: string, rows: CapacityRow[]): BedCapacity[] {
  return rows
    .filter((row) => row.hospital_id === hospitalId)
    .sort((a, b) => BED_ORDER.indexOf(a.bed_type) - BED_ORDER.indexOf(b.bed_type))
    .map((row) => ({
      bed_type: row.bed_type,
      available: row.available,
      held: row.held,
      updated_at: row.updated_at?.toISOString() ?? null,
      updated_by: row.updated_by,
    }));
}
