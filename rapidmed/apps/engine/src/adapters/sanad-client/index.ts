/** Sanad FHIR client: the front door. Owner: Marwan. Only adapters may call outside services. */
export { PATIENT_SUMMARY_PORT, type PatientSummaryPort, type SummaryRequest } from './patient-summary.port.js';
export { SanadClientModule } from './sanad-client.module.js';
