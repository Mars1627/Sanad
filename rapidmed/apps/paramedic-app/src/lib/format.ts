import type { VitalSign } from '@rapidmed/contracts';

export const VITAL_LABELS: Record<VitalSign, { label: string; unit: string }> = {
  heart_rate: { label: 'Heart rate', unit: 'bpm' },
  systolic_bp: { label: 'Systolic BP', unit: 'mmHg' },
  diastolic_bp: { label: 'Diastolic BP', unit: 'mmHg' },
  resp_rate: { label: 'Breathing rate', unit: '/min' },
  spo2: { label: 'SpO₂', unit: '%' },
};

/** Triage levels 1 (most urgent) to 5, with the usual five-level colours. */
export const TRIAGE = [
  { level: 1, name: 'Immediate', colour: '#c62828' },
  { level: 2, name: 'Very urgent', colour: '#ef6c00' },
  { level: 3, name: 'Urgent', colour: '#f9a825' },
  { level: 4, name: 'Standard', colour: '#2e7d32' },
  { level: 5, name: 'Non-urgent', colour: '#1565c0' },
] as const;

export function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function minutes(seconds: number): string {
  return `${Math.max(1, Math.round(seconds / 60))} min`;
}
