import { Module } from '@nestjs/common';
import { PATIENT_SUMMARY_PORT } from './patient-summary.port.js';
import { SanadClientAdapter } from './sanad-client.adapter.js';
import { SanadSignIn } from './sanad-sign-in.js';

/** Sanad FHIR client behind PatientSummaryPort (SAD Table 12). Owner: Marwan; sign-in to Sanad: Omar. */
@Module({
  providers: [SanadSignIn, { provide: PATIENT_SUMMARY_PORT, useClass: SanadClientAdapter }],
  exports: [PATIENT_SUMMARY_PORT],
})
export class SanadClientModule {}
