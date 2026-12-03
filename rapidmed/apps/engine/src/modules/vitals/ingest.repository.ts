import { Injectable } from '@nestjs/common';
import type { OutboxEntryOf, VitalSigns } from '@rapidmed/contracts';
import { Database, type Queryable } from '../../platform/db/database.js';

/** One case as the ingest schema stores it. */
export interface IncidentRow {
  incident_id: string;
  ambulance_id: string | null;
  triage_level: number | null;
  opened_at: Date | null;
  handed_over_at: Date | null;
}

/** One vital-signs reading. */
export interface VitalsRow {
  incident_id: string;
  entry_id: string;
  recorded_at: Date;
  values: VitalSigns;
}

interface VitalsSqlRow {
  incident_id: string;
  entry_id: string;
  recorded_at: Date;
  heart_rate: number | null;
  systolic_bp: number | null;
  diastolic_bp: number | null;
  resp_rate: number | null;
  spo2: number | null;
}

/** Who sent an entry: the crew member, their ambulance and their tablet. */
export interface EntrySource {
  user_id: string;
  ambulance_id: string | null;
  device_id: string;
}

/** All SQL of the ingest schema. Only Vitals ingest uses it (SAD Section 3.5). */
@Injectable()
export class IngestRepository {
  constructor(private readonly db: Database) {}

  /**
   * Locks this crew member's stream on this tablet until the transaction ends, so two
   * requests for the same stream (two tabs, or a retry) store entries one after the other.
   * A stream we have never seen starts just before its first entry.
   */
  async lockStream(tx: Queryable, deviceId: string, userId: string, startAt: number): Promise<number> {
    await tx.query(
      `INSERT INTO ingest.device_stream (device_id, user_id, ack_seq) VALUES ($1, $2, $3)
       ON CONFLICT (device_id, user_id) DO NOTHING`,
      [deviceId, userId, startAt],
    );
    const { rows } = await tx.query<{ ack_seq: string }>(
      'SELECT ack_seq FROM ingest.device_stream WHERE device_id = $1 AND user_id = $2 FOR UPDATE',
      [deviceId, userId],
    );
    return Number(rows[0]!.ack_seq);
  }

  async setAckSeq(tx: Queryable, deviceId: string, userId: string, ackSeq: number): Promise<void> {
    await tx.query('UPDATE ingest.device_stream SET ack_seq = $3, updated_at = now() WHERE device_id = $1 AND user_id = $2', [
      deviceId,
      userId,
      ackSeq,
    ]);
  }

  /**
   * Makes the case if it is new, owned by the sender's ambulance. Answers false if the
   * case belongs to another ambulance: a crew may only add to its own cases.
   */
  async claimIncident(tx: Queryable, incidentId: string, source: EntrySource): Promise<boolean> {
    await tx.query(
      `INSERT INTO ingest.incident (incident_id, ambulance_id, opened_by) VALUES ($1, $2, $3)
       ON CONFLICT (incident_id) DO NOTHING`,
      [incidentId, source.ambulance_id, source.user_id],
    );
    const { rows } = await tx.query<{ ambulance_id: string | null }>('SELECT ambulance_id FROM ingest.incident WHERE incident_id = $1', [
      incidentId,
    ]);
    return rows[0]!.ambulance_id === source.ambulance_id;
  }

  /** The time of the case's incident_opened entry. */
  async setOpened(tx: Queryable, incidentId: string, openedAt: string): Promise<void> {
    await tx.query('UPDATE ingest.incident SET opened_at = COALESCE(opened_at, $2), updated_at = now() WHERE incident_id = $1', [
      incidentId,
      openedAt,
    ]);
  }

  async setPatient(tx: Queryable, incidentId: string, patientRef: string): Promise<void> {
    await tx.query('UPDATE ingest.incident SET patient_ref = $2, updated_at = now() WHERE incident_id = $1', [incidentId, patientRef]);
  }

  /** Keeps the most recently recorded triage level, whatever order the entries arrive in. */
  async setTriage(tx: Queryable, incidentId: string, level: number, recordedAt: string): Promise<void> {
    await tx.query(
      `UPDATE ingest.incident SET triage_level = $2, triage_at = $3, updated_at = now()
       WHERE incident_id = $1 AND (triage_at IS NULL OR triage_at <= $3)`,
      [incidentId, level, recordedAt],
    );
  }

  async setHandover(tx: Queryable, incidentId: string, recordedAt: string, hospitalId: string | null): Promise<void> {
    await tx.query(
      `UPDATE ingest.incident
         SET handed_over_at = COALESCE(handed_over_at, $2),
             handover_hospital_id = COALESCE(handover_hospital_id, $3),
             updated_at = now()
       WHERE incident_id = $1`,
      [incidentId, recordedAt, hospitalId],
    );
  }

  async insertVitals(tx: Queryable, entry: OutboxEntryOf<'vitals'>, source: EntrySource): Promise<void> {
    const v = entry.payload.values;
    await tx.query(
      `INSERT INTO ingest.vitals_entry
         (entry_id, incident_id, device_id, user_id, seq, recorded_at,
          heart_rate, systolic_bp, diastolic_bp, resp_rate, spo2, supersedes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT DO NOTHING`,
      [
        entry.entry_id,
        entry.incident_id,
        source.device_id,
        source.user_id,
        entry.seq,
        entry.recorded_at,
        v.heart_rate ?? null,
        v.systolic_bp ?? null,
        v.diastolic_bp ?? null,
        v.resp_rate ?? null,
        v.spo2 ?? null,
        entry.payload.supersedes ?? null,
      ],
    );
  }

  async incidents(incidentIds: string[]): Promise<IncidentRow[]> {
    if (incidentIds.length === 0) return [];
    const { rows } = await this.db.query<IncidentRow>(
      `SELECT incident_id, ambulance_id, triage_level, opened_at, handed_over_at
       FROM ingest.incident WHERE incident_id = ANY($1::uuid[])`,
      [incidentIds],
    );
    return rows;
  }

  /** The newest `perIncident` readings of each case, newest first, leaving out corrected ones. */
  async latestVitals(incidentIds: string[], perIncident: number): Promise<VitalsRow[]> {
    if (incidentIds.length === 0) return [];
    const { rows } = await this.db.query<VitalsSqlRow>(
      `SELECT incident_id, entry_id, recorded_at, heart_rate, systolic_bp, diastolic_bp, resp_rate, spo2
       FROM (
         SELECT v.*, row_number() OVER (PARTITION BY v.incident_id ORDER BY v.recorded_at DESC, v.seq DESC) AS n
         FROM ingest.vitals_entry v
         WHERE v.incident_id = ANY($1::uuid[])
           AND NOT EXISTS (SELECT 1 FROM ingest.vitals_entry c WHERE c.incident_id = v.incident_id AND c.supersedes = v.entry_id)
       ) newest
       WHERE n <= $2
       ORDER BY incident_id, recorded_at DESC, seq DESC`,
      [incidentIds, perIncident],
    );
    return rows.map((row) => ({
      incident_id: row.incident_id,
      entry_id: row.entry_id,
      recorded_at: row.recorded_at,
      values: withoutNulls({
        heart_rate: row.heart_rate,
        systolic_bp: row.systolic_bp,
        diastolic_bp: row.diastolic_bp,
        resp_rate: row.resp_rate,
        spo2: row.spo2,
      }),
    }));
  }
}

function withoutNulls(values: Record<keyof VitalSigns, number | null>): VitalSigns {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== null)) as VitalSigns;
}
