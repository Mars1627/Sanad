import { Module } from '@nestjs/common';
import { PATIENT_SUMMARY_PORT } from './patient-summary.port.js';
import { SanadClientAdapter } from './sanad-client.adapter.js';

/** Sanad FHIR client behind PatientSummaryPort (SAD Table 12). Owner: Marwan. */
@Module({
  providers: [{ provide: PATIENT_SUMMARY_PORT, useClass: SanadClientAdapter }],
  exports: [PATIENT_SUMMARY_PORT],
})
export class SanadClientModule {}
