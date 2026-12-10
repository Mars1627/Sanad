import { ProblemException } from '../../platform/http/problem.js';
import { buildSummaryBatch, mapBatchResponseToSummary } from './fhir-mapping.js';

function searchset(resources: unknown[]) {
  return {
    resourceType: 'Bundle',
    type: 'searchset',
    total: resources.length,
    entry: resources.map((resource) => ({ resource })),
  };
}

describe('FHIR batch mapping', () => {
  it('builds a 4-entry GET batch Bundle for a patient', () => {
    const batch = buildSummaryBatch('P-1029') as { resourceType: string; type: string; entry: Array<{ request: { method: string; url: string } }> };
    expect(batch.resourceType).toBe('Bundle');
    expect(batch.type).toBe('batch');
    expect(batch.entry.map((e) => `${e.request.method} ${e.request.url}`)).toEqual([
      'GET Patient/P-1029',
      'GET AllergyIntolerance?patient=P-1029',
      'GET Condition?patient=P-1029',
      'GET MedicationStatement?patient=P-1029',
    ]);
  });

  it('maps a full batch-response into a PatientSummary', () => {
    const summary = mapBatchResponseToSummary('P-1029', {
      resourceType: 'Bundle',
      type: 'batch-response',
      entry: [
        { response: { status: '200 OK' }, resource: { resourceType: 'Patient', id: 'P-1029' } },
        {
          response: { status: '200 OK' },
          resource: searchset([{ resourceType: 'AllergyIntolerance', code: { text: 'Penicillin' } }]),
        },
        {
          response: { status: '200 OK' },
          resource: searchset([{ resourceType: 'Condition', code: { text: 'Asthma' } }]),
        },
        {
          response: { status: '200 OK' },
          resource: searchset([{ resourceType: 'MedicationStatement', medicationCodeableConcept: { text: 'Salbutamol' } }]),
        },
      ],
    });

    expect(summary).toEqual({
      patient_ref: 'P-1029',
      source: 'sanad',
      allergies: ['Penicillin'],
      conditions: ['Asthma'],
      medications: ['Salbutamol'],
      missing: [],
    });
  });

  it('keeps allergies and conditions when MedicationStatement fails (partial mode)', () => {
    const summary = mapBatchResponseToSummary('P-1029', {
      resourceType: 'Bundle',
      type: 'batch-response',
      entry: [
        { response: { status: '200 OK' }, resource: { resourceType: 'Patient', id: 'P-1029' } },
        {
          response: { status: '200 OK' },
          resource: searchset([{ resourceType: 'AllergyIntolerance', code: { text: 'Penicillin' } }]),
        },
        {
          response: { status: '200 OK' },
          resource: searchset([{ resourceType: 'Condition', code: { text: 'Asthma' } }]),
        },
        { response: { status: '500 Internal Server Error' } },
      ],
    });

    expect(summary.allergies).toEqual(['Penicillin']);
    expect(summary.conditions).toEqual(['Asthma']);
    expect(summary.medications).toEqual([]);
    expect(summary.missing).toEqual(['medications']);
  });

  it('throws 404 NOT_FOUND when the Patient entry returns 404', () => {
    expect(() =>
      mapBatchResponseToSummary('P-9999', {
        resourceType: 'Bundle',
        type: 'batch-response',
        entry: [
          { response: { status: '404 Not Found' } },
          { response: { status: '200 OK' }, resource: searchset([]) },
          { response: { status: '200 OK' }, resource: searchset([]) },
          { response: { status: '200 OK' }, resource: searchset([]) },
        ],
      }),
    ).toThrow(ProblemException);
  });

  it('throws 503 SANAD_UNAVAILABLE on a malformed response', () => {
    try {
      mapBatchResponseToSummary('P-1029', { resourceType: 'OperationOutcome' });
      throw new Error('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(ProblemException);
      expect((err as ProblemException).getStatus()).toBe(503);
      expect((err as ProblemException).body.code).toBe('SANAD_UNAVAILABLE');
    }
  });
});
