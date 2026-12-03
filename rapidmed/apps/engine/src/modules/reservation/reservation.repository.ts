import { Injectable } from '@nestjs/common';
import type { BedType, ReservationStatus } from '@rapidmed/contracts';
import { Database, type Queryable } from '../../platform/db/database.js';

export interface HospitalRow {
  hospital_id: string;
  name: string;
  lat: number;
  lon: number;
}

export interface CapacityRow {
  hospital_id: string;
  bed_type: BedType;
  available: number;
  held: number;
  updated_at: Date | null;
  updated_by: string | null;
}

export interface ReservationRow {
  reservation_id: string;
  idempotency_key: string;
  requested_by: string;
  ambulance_id: string | null;
  incident_id: string;
  hospital_id: string;
  bed_type: BedType;
  outcome: 'reserved' | 'no_bed';
  status: ReservationStatus | null;
  eta: Date | null;
  eta_estimated: boolean;
  expires_at: Date | null;
}

export type NewHold = Omit<ReservationRow, 'outcome' | 'status'>;

const RESERVATION_COLUMNS = `reservation_id, idempotency_key, requested_by, ambulance_id, incident_id, hospital_id,
  bed_type, outcome, status, eta, eta_estimated, expires_at`;

/** Reads and writes the reservation schema only (SAD Section 3.5). */
@Injectable()
export class ReservationRepository {
  constructor(private readonly db: Database) {}

  async hospital(hospitalId: string): Promise<HospitalRow | null> {
    const { rows } = await this.db.query<HospitalRow>(
      'SELECT hospital_id, name, lat, lon FROM reservation.hospital WHERE hospital_id = $1 AND active',
      [hospitalId],
    );
    return rows[0] ?? null;
  }

  async hospitals(): Promise<HospitalRow[]> {
    const { rows } = await this.db.query<HospitalRow>(
      'SELECT hospital_id, name, lat, lon FROM reservation.hospital WHERE active ORDER BY hospital_id',
    );
    return rows;
  }

  /** The beds of these hospitals, or of every hospital. */
  async capacities(hospitalIds?: string[]): Promise<CapacityRow[]> {
    const { rows } = await this.db.query<CapacityRow>(
      `SELECT hospital_id, bed_type, available, held, updated_at, updated_by
         FROM reservation.bed_capacity
        WHERE $1::text[] IS NULL OR hospital_id = ANY($1::text[])
        ORDER BY hospital_id, bed_type`,
      [hospitalIds ?? null],
    );
    return rows;
  }

  /** Active hospitals with at least one free bed of this type (for Ranking). */
  async withFreeBeds(bedType: BedType): Promise<Array<HospitalRow & { free_beds: number; updated_at: Date | null }>> {
    const { rows } = await this.db.query<HospitalRow & { free_beds: number; updated_at: Date | null }>(
      `SELECT h.hospital_id, h.name, h.lat, h.lon, c.available - c.held AS free_beds, c.updated_at
         FROM reservation.hospital h
         JOIN reservation.bed_capacity c ON c.hospital_id = h.hospital_id
        WHERE h.active AND c.bed_type = $1 AND c.held < c.available`,
      [bedType],
    );
    return rows;
  }

  /**
   * Step (a) of ADR-002: stores the request under its Idempotency-Key. Returns false
   * when the key is already there; if another transaction is storing the same key
   * right now, this waits for it to finish first, so a retry never races its original.
   */
  async insertHold(tx: Queryable, hold: NewHold): Promise<boolean> {
    const { rowCount } = await tx.query(
      `INSERT INTO reservation.reservation
              (reservation_id, idempotency_key, requested_by, ambulance_id, incident_id, hospital_id,
               bed_type, outcome, status, eta, eta_estimated, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'reserved', 'held', $8, $9, $10)
       ON CONFLICT (idempotency_key) DO NOTHING`,
      [
        hold.reservation_id,
        hold.idempotency_key,
        hold.requested_by,
        hold.ambulance_id,
        hold.incident_id,
        hold.hospital_id,
        hold.bed_type,
        hold.eta,
        hold.eta_estimated,
        hold.expires_at,
      ],
    );
    return rowCount === 1;
  }

  /**
   * Step (b) of ADR-002: takes one bed if one is free. The UPDATE locks the
   * hospital's row for this bed type; a second request for the same row waits for
   * the first to commit, then checks held < available again on the new values,
   * so only one of them can take the last bed.
   */
  async takeBed(tx: Queryable, hospitalId: string, bedType: BedType): Promise<boolean> {
    const { rowCount } = await tx.query(
      `UPDATE reservation.bed_capacity SET held = held + 1
        WHERE hospital_id = $1 AND bed_type = $2 AND held < available`,
      [hospitalId, bedType],
    );
    return rowCount === 1;
  }

  /** Step (c) of ADR-002: no bed was free, so the stored outcome is "no bed". */
  async markNoBed(tx: Queryable, reservationId: string): Promise<void> {
    await tx.query(
      `UPDATE reservation.reservation
          SET outcome = 'no_bed', status = NULL, eta = NULL, expires_at = NULL, updated_at = now()
        WHERE reservation_id = $1`,
      [reservationId],
    );
  }

  async byKey(idempotencyKey: string, db: Queryable = this.db): Promise<ReservationRow | null> {
    const { rows } = await db.query<ReservationRow>(
      `SELECT ${RESERVATION_COLUMNS} FROM reservation.reservation WHERE idempotency_key = $1`,
      [idempotencyKey],
    );
    return rows[0] ?? null;
  }

  async byId(reservationId: string, db: Queryable = this.db): Promise<ReservationRow | null> {
    const { rows } = await db.query<ReservationRow>(
      `SELECT ${RESERVATION_COLUMNS} FROM reservation.reservation WHERE reservation_id = $1`,
      [reservationId],
    );
    return rows[0] ?? null;
  }

  /** Ends one active hold. Returns it, or null if it was no longer held (already released or expired). */
  async endHold(tx: Queryable, reservationId: string, status: 'released' | 'expired'): Promise<ReservationRow | null> {
    const { rows } = await tx.query<ReservationRow>(
      `UPDATE reservation.reservation SET status = $2, updated_at = now()
        WHERE reservation_id = $1 AND status = 'held'
        RETURNING ${RESERVATION_COLUMNS}`,
      [reservationId, status],
    );
    return rows[0] ?? null;
  }

  /** Ends up to `limit` holds whose time is up. Holds another engine is ending right now are skipped. */
  async expireDue(tx: Queryable, limit: number): Promise<ReservationRow[]> {
    const { rows } = await tx.query<ReservationRow>(
      `UPDATE reservation.reservation SET status = 'expired', updated_at = now()
        WHERE reservation_id IN (
                SELECT reservation_id FROM reservation.reservation
                 WHERE status = 'held' AND expires_at <= now()
                 ORDER BY expires_at
                 LIMIT $1
                   FOR UPDATE SKIP LOCKED)
        RETURNING ${RESERVATION_COLUMNS}`,
      [limit],
    );
    return rows;
  }

  /** Gives `count` held beds back to the hospital. */
  async giveBack(tx: Queryable, hospitalId: string, bedType: BedType, count: number): Promise<void> {
    await tx.query(
      `UPDATE reservation.bed_capacity SET held = held - LEAST(held, $3)
        WHERE hospital_id = $1 AND bed_type = $2`,
      [hospitalId, bedType, count],
    );
  }

  /** The coordinator sets the number of available beds of one type (US-06). False if there is no such row. */
  async setAvailable(tx: Queryable, hospitalId: string, bedType: BedType, available: number, username: string): Promise<boolean> {
    const { rowCount } = await tx.query(
      `UPDATE reservation.bed_capacity SET available = $3, updated_at = now(), updated_by = $4
        WHERE hospital_id = $1 AND bed_type = $2
          AND hospital_id IN (SELECT hospital_id FROM reservation.hospital WHERE active)`,
      [hospitalId, bedType, available, username],
    );
    return rowCount === 1;
  }

  /** Active holds at one hospital, soonest arrival first (who is coming, US-07). */
  async heldAt(hospitalId: string): Promise<ReservationRow[]> {
    const { rows } = await this.db.query<ReservationRow>(
      `SELECT ${RESERVATION_COLUMNS} FROM reservation.reservation
        WHERE hospital_id = $1 AND status = 'held'
        ORDER BY eta`,
      [hospitalId],
    );
    return rows;
  }

  /** Adds a hospital and its beds if they are not there yet (demo data). */
  async addHospital(hospital: HospitalRow, available: Record<BedType, number>): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const { rowCount } = await tx.query(
        `INSERT INTO reservation.hospital (hospital_id, name, lat, lon) VALUES ($1, $2, $3, $4)
         ON CONFLICT (hospital_id) DO NOTHING`,
        [hospital.hospital_id, hospital.name, hospital.lat, hospital.lon],
      );
      for (const [bedType, count] of Object.entries(available)) {
        await tx.query(
          `INSERT INTO reservation.bed_capacity (hospital_id, bed_type, available) VALUES ($1, $2, $3)
           ON CONFLICT (hospital_id, bed_type) DO NOTHING`,
          [hospital.hospital_id, bedType, count],
        );
      }
      return rowCount === 1;
    });
  }
}
