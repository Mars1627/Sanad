import type { OutboxEntry, TriageLevel, VitalSigns } from '@rapidmed/contracts';

/** One reading as the crew sees it on the tablet. */
export interface Reading {
  entry_id: string;
  seq: number;
  recorded_at: string;
  values: VitalSigns;
  /** The engine has stored it. */
  sent: boolean;
  /** The reading this one corrects, if any. */
  supersedes: string | null;
  /** A later reading corrected this one. */
  corrected: boolean;
}

/** One case, rebuilt from its entries (entries are facts that never change, ADR-003). */
export interface CaseView {
  incident_id: string;
  opened_at: string;
  patient_ref: string | null;
  triage_level: TriageLevel | null;
  handed_over_at: string | null;
  handover_hospital_id: string | null;
  /** Newest first. */
  readings: Reading[];
  /** Entries of this case still waiting for the engine. */
  waiting: number;
  /** Every entry of the case (for the purge after handover). */
  entries: OutboxEntry[];
}

/** Hours after handover before a case is deleted from the tablet (R-5). */
export const PURGE_AFTER_HANDOVER_HOURS = 24;

/** Builds every case from one person's entries. Open cases first, then newest first. */
export function buildCases(entries: OutboxEntry[], ackSeq: number): CaseView[] {
  const cases = new Map<string, CaseView>();
  const correctedIds = new Set(entries.flatMap((e) => (e.kind === 'vitals' && e.payload.supersedes ? [e.payload.supersedes] : [])));

  for (const entry of [...entries].sort((a, b) => a.seq - b.seq)) {
    let view = cases.get(entry.incident_id);
    if (!view) {
      view = {
        incident_id: entry.incident_id,
        opened_at: entry.recorded_at,
        patient_ref: null,
        triage_level: null,
        handed_over_at: null,
        handover_hospital_id: null,
        readings: [],
        waiting: 0,
        entries: [],
      };
      cases.set(entry.incident_id, view);
    }
    view.entries.push(entry);
    if (entry.seq > ackSeq) view.waiting++;
    switch (entry.kind) {
      case 'incident_opened':
        view.opened_at = entry.recorded_at;
        break;
      case 'patient_identified':
        view.patient_ref = entry.payload.patient_ref;
        break;
      case 'triage':
        view.triage_level = entry.payload.level;
        break;
      case 'handover':
        view.handed_over_at ??= entry.recorded_at;
        view.handover_hospital_id = entry.payload.hospital_id ?? view.handover_hospital_id;
        break;
      case 'vitals':
        view.readings.push({
          entry_id: entry.entry_id,
          seq: entry.seq,
          recorded_at: entry.recorded_at,
          values: entry.payload.values,
          sent: entry.seq <= ackSeq,
          supersedes: entry.payload.supersedes ?? null,
          corrected: correctedIds.has(entry.entry_id),
        });
        break;
      case 'summary_read':
        break;
    }
  }

  for (const view of cases.values()) view.readings.reverse();
  return [...cases.values()].sort((a, b) => {
    if ((a.handed_over_at === null) !== (b.handed_over_at === null)) return a.handed_over_at === null ? -1 : 1;
    return Date.parse(b.opened_at) - Date.parse(a.opened_at);
  });
}

/** Cases handed over more than 24 hours ago with nothing waiting: safe to delete from the tablet. */
export function casesToPurge(cases: CaseView[], now: Date): CaseView[] {
  const limit = now.getTime() - PURGE_AFTER_HANDOVER_HOURS * 3_600_000;
  return cases.filter((c) => c.handed_over_at !== null && Date.parse(c.handed_over_at) < limit && c.waiting === 0);
}
