import type { PatientSummary } from '@rapidmed/contracts';
import { problems } from '../../platform/http/problem.js';
import { sanadUnavailable } from './sanad-sign-in.js';

interface FhirCoding {
  display?: unknown;
}

interface FhirCodeableConcept {
  text?: unknown;
  coding?: FhirCoding[];
}

interface FhirResource {
  resourceType?: unknown;
  code?: FhirCodeableConcept;
  medicationCodeableConcept?: FhirCodeableConcept;
  entry?: Array<{ resource?: FhirResource }>;
}

interface FhirBatchResponseEntry {
  response?: { status?: unknown };
  resource?: FhirResource;
}

interface FhirBatchResponse {
  resourceType?: unknown;
  type?: unknown;
  entry?: FhirBatchResponseEntry[];
}

/** Builds a single FHIR R4 batch Bundle fetching Patient, AllergyIntolerance, Condition, and MedicationStatement. */
export function buildSummaryBatch(patientRef: string): unknown {
  const encoded = encodeURIComponent(patientRef);
  return {
    resourceType: 'Bundle',
    type: 'batch',
    entry: [
      { request: { method: 'GET', url: `Patient/${encoded}` } },
      { request: { method: 'GET', url: `AllergyIntolerance?patient=${encoded}` } },
      { request: { method: 'GET', url: `Condition?patient=${encoded}` } },
      { request: { method: 'GET', url: `MedicationStatement?patient=${encoded}` } },
    ],
  };
}

function parseStatus(raw: unknown): number {
  if (typeof raw !== 'string') return 500;
  const parsed = Number.parseInt(raw.trim().split(/\s+/)[0] ?? '', 10);
  return Number.isFinite(parsed) ? parsed : 500;
}

function conceptLabel(concept: FhirCodeableConcept | undefined): string | null {
  if (!concept) return null;
  if (typeof concept.text === 'string' && concept.text.trim()) return concept.text.trim();
  const display = concept.coding?.[0]?.display;
  if (typeof display === 'string' && display.trim()) return display.trim();
  return null;
}

function extractLabels(
  entry: FhirBatchResponseEntry | undefined,
  field: 'code' | 'medicationCodeableConcept',
  sectionName: string,
  missing: string[],
): string[] {
  const status = parseStatus(entry?.response?.status);
  if (status < 200 || status >= 300) {
    missing.push(sectionName);
    return [];
  }
  const items = entry?.resource?.entry;
  if (!Array.isArray(items)) return [];

  const labels: string[] = [];
  for (const item of items) {
    const label = conceptLabel(item.resource?.[field]);
    if (label) labels.push(label);
  }
  return labels;
}

/**
 * Translates Sanad's FHIR R4 batch-response Bundle into RapidMed's PatientSummary.
 * - Unknown patient (entry 0 is 404) -> throws 404 NOT_FOUND.
 * - Partial failure (e.g. MedicationStatement 500) -> returns remaining sections and lists the failed one in `missing`.
 */
export function mapBatchResponseToSummary(patientRef: string, raw: unknown): PatientSummary {
  const bundle = raw as FhirBatchResponse | null;
  if (
    !bundle ||
    bundle.resourceType !== 'Bundle' ||
    bundle.type !== 'batch-response' ||
    !Array.isArray(bundle.entry) ||
    bundle.entry.length < 4
  ) {
    throw sanadUnavailable('Sanad returned an unexpected FHIR batch response.');
  }

  const patientStatus = parseStatus(bundle.entry[0]?.response?.status);
  if (patientStatus === 404) {
    throw problems.notFound(`Patient ${patientRef} was not found in Sanad.`);
  }
  if (patientStatus < 200 || patientStatus >= 300) {
    throw sanadUnavailable(`Sanad could not verify patient ${patientRef} (${patientStatus}).`);
  }

  const missing: string[] = [];
  const allergies = extractLabels(bundle.entry[1], 'code', 'allergies', missing);
  const conditions = extractLabels(bundle.entry[2], 'code', 'conditions', missing);
  const medications = extractLabels(bundle.entry[3], 'medicationCodeableConcept', 'medications', missing);

  return {
    patient_ref: patientRef,
    source: 'sanad',
    allergies,
    conditions,
    medications,
    missing,
  };
}
