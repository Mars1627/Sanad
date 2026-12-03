import { Module } from '@nestjs/common';
import { SanadClientModule } from '../../adapters/sanad-client/index.js';
import { AuditController } from './audit.controller.js';
import { BreakglassAuditApi } from './breakglass-audit.api.js';
import { BreakglassService } from './breakglass.service.js';
import { SummariesController } from './summaries.controller.js';

/**
 * Break-glass and audit (SAD Table 7). Owner: Marwan.
 * Validates the reason, writes the tamper-evident audit record first, then asks for the summary.
 */
@Module({
  imports: [SanadClientModule],
  controllers: [SummariesController, AuditController],
  providers: [BreakglassService, BreakglassAuditApi],
  exports: [BreakglassAuditApi],
})
export class BreakglassAuditModule {}
