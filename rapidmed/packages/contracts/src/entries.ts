import { z } from 'zod';
import { IsoDateTime, ShortId, Uuid } from './common.js';

/**
 * Offline vital signs (US-02, ASR-2, QAS-1, ADR-003).
 *
 * The paramedic app saves every entry on the tablet first, numbers it
 * (seq 1, 2, 3 ... for each crew member on each tablet) and sends the
 * entries in that order to POST /api/v1/entries. The engine stores each
 * entry once and answers with ack_seq, the highest number it has stored
 * with no gap before it. The app then counts every entry up to ack_seq as sent.
 */

/** Hard limits: values outside these are impossible and are refused. */
export const VITAL_LIMITS = {
  /** beats per minute */
  heart_rate: [0, 300],
  /** mmHg */
  systolic_bp: [0, 300],
  /** mmHg */
  diastolic_bp: [0, 250],
  /** breaths per minute */
  resp_rate: [0, 100],
  /** oxygen saturation in % */
  spo2: [0, 100],
} as const;

const vital = (field: keyof typeof VITAL_LIMITS) =>
  z.number().int().min(VITAL_LIMITS[field][0]).max(VITAL_LIMITS[field][1]).optional();

export const VitalSigns = z
  .object({
    heart_rate: vital('heart_rate'),
    systolic_bp: vital('systolic_bp'),
    diastolic_bp: vital('diastolic_bp'),
    resp_rate: vital('resp_rate'),
    spo2: vital('spo2'),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Record at least one vital sign',
  })
  .refine((v) => v.systolic_bp === undefined || v.diastolic_bp === undefined || v.diastolic_bp < v.systolic_bp, {
    message: 'Diastolic pressure must be lower than systolic pressure',
    path: ['diastolic_bp'],
  });
export type VitalSigns = z.infer<typeof VitalSigns>;
export type VitalSign = keyof VitalSigns;

export const VITAL_SIGN_FIELDS = ['heart_rate', 'systolic_bp', 'diastolic_bp', 'resp_rate', 'spo2'] as const satisfies readonly VitalSign[];

/**
 * Soft limits: values outside these are possible but unusual, so the app
 * asks the paramedic to check them before saving (QAS-7).
 */
export const PLAUSIBLE_RANGES: Record<VitalSign, readonly [number, number]> = {
  heart_rate: [30, 220],
  systolic_bp: [60, 250],
  diastolic_bp: [30, 150],
  resp_rate: [6, 50],
  spo2: [70, 100],
};

/** Lists the fields whose values are possible but unusual. */
export function implausibleFields(values: VitalSigns): VitalSign[] {
  return VITAL_SIGN_FIELDS.filter((field) => {
    const value = values[field];
    if (value === undefined) return false;
    const [low, high] = PLAUSIBLE_RANGES[field];
    return value < low || value > high;
  });
}

/** Triage level 1 (most urgent) to 5 (least urgent). */
export const TriageLevel = z.number().int().min(1).max(5);
export type TriageLevel = z.infer<typeof TriageLevel>;

export const ENTRY_KINDS = [
  'incident_opened',
  'patient_identified',
  'vitals',
  'triage',
  'handover',
  'summary_read',
] as const;
export const EntryKind = z.enum(ENTRY_KINDS);
export type EntryKind = z.infer<typeof EntryKind>;

const entryBase = {
  /** Made on the tablet; the engine stores each entry_id once. */
  entry_id: Uuid,
  /** 1, 2, 3 ... per crew member per tablet, with no gaps. */
  seq: z.number().int().min(1),
  /** Every case carries one incident_id, made on the tablet when the case starts. */
  incident_id: Uuid,
  /** When the paramedic recorded it (tablet clock). */
  recorded_at: IsoDateTime,
};

export const OutboxEntry = z.discriminatedUnion('kind', [
  z.object({ ...entryBase, kind: z.literal('incident_opened'), payload: z.object({}) }),
  z.object({
    ...entryBase,
    kind: z.literal('patient_identified'),
    payload: z.object({ patient_ref: z.string().trim().min(1).max(64) }),
  }),
  z.object({
    ...entryBase,
    kind: z.literal('vitals'),
    payload: z.object({ values: VitalSigns, supersedes: Uuid.optional() }),
  }),
  z.object({ ...entryBase, kind: z.literal('triage'), payload: z.object({ level: TriageLevel }) }),
  z.object({ ...entryBase, kind: z.literal('handover'), payload: z.object({ hospital_id: ShortId.optional() }) }),
  z.object({
    ...entryBase,
    kind: z.literal('summary_read'),
    payload: z.object({
      patient_ref: z.string().trim().min(1).max(64),
      access: z.enum(['consent', 'break_glass']),
      reason: z.string().max(500).optional(),
    }),
  }),
]);
export type OutboxEntry = z.infer<typeof OutboxEntry>;
export type OutboxEntryOf<K extends EntryKind> = Extract<OutboxEntry, { kind: K }>;

/** POST /api/v1/entries (paramedic). At most 100 entries, in seq order with no gaps. */
export const PostEntriesRequest = z
  .object({
    /** The tablet's own ID, made once when the app is first opened on it. */
    device_id: Uuid,
    entries: z.array(OutboxEntry).min(1).max(100),
  })
  .refine((body) => body.entries.every((e, i, all) => i === 0 || e.seq === all[i - 1]!.seq + 1), {
    message: 'Entries must be sent in seq order with no gaps',
    path: ['entries'],
  });
export type PostEntriesRequest = z.infer<typeof PostEntriesRequest>;

export const PostEntriesResponse = z.object({
  /** The highest seq stored for this crew member on this tablet, with no gap before it. */
  ack_seq: z.number().int().min(0),
  /** Entries stored by this request. */
  applied: z.number().int().min(0),
  /**
   * Entries this request did not store: already stored before (a safe retry), or
   * about another ambulance's case. Either way they count as done.
   */
  skipped: z.number().int().min(0),
});
export type PostEntriesResponse = z.infer<typeof PostEntriesResponse>;
