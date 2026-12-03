import { Module } from '@nestjs/common';
import { BreakglassAuditModule } from '../breakglass-audit/index.js';
import { NotificationModule } from '../notification/index.js';
import { ReservationModule } from '../reservation/index.js';
import { EntriesController } from './entries.controller.js';
import { IncomingController } from './incoming.controller.js';
import { IngestRepository } from './ingest.repository.js';
import { IngestService } from './ingest.service.js';

/**
 * Vitals ingest (SAD Table 7). Owner: Omar.
 * Idempotent receiver for the app's offline outbox; owns incidents and vital signs,
 * and builds each hospital's incoming list from Reservation's "who is coming".
 */
@Module({
  imports: [ReservationModule, NotificationModule, BreakglassAuditModule],
  controllers: [EntriesController, IncomingController],
  providers: [IngestRepository, IngestService],
})
export class VitalsModule {}
