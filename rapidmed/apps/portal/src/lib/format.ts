import type { VitalSign } from '@rapidmed/contracts';

export const TRIAGE: Record<number, { name: string; colour: string }> = {
  1: { name: 'Immediate', colour: '#c62828' },
  2: { name: 'Very urgent', colour: '#ef6c00' },
  3: { name: 'Urgent', colour: '#f9a825' },
  4: { name: 'Standard', colour: '#2e7d32' },
  5: { name: 'Non-urgent', colour: '#1565c0' },
};

export const VITAL_LABELS: Record<VitalSign, { short: string; unit: string }> = {
  heart_rate: { short: 'HR', unit: 'bpm' },
  systolic_bp: { short: 'SBP', unit: 'mmHg' },
  diastolic_bp: { short: 'DBP', unit: 'mmHg' },
  resp_rate: { short: 'RR', unit: '/min' },
  spo2: { short: 'SpO₂', unit: '%' },
};

export const BED_NAMES = { resuscitation: 'Resuscitation bay', icu: 'ICU bed', general: 'General bed' } as const;

export function clock(iso: string, seconds = false): string {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}) });
}

/** "in 8 min", "now", "2 min ago". */
export function relative(iso: string, now: number): string {
  const minutes = Math.round((Date.parse(iso) - now) / 60_000);
  if (minutes === 0) return 'now';
  return minutes > 0 ? `in ${minutes} min` : `${-minutes} min ago`;
}
