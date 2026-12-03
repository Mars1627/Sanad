import { Module } from '@nestjs/common';
import { AccessModule } from './modules/access/index.js';
import { BreakglassAuditModule } from './modules/breakglass-audit/index.js';
import { FleetModule } from './modules/fleet/index.js';
import { NotificationModule } from './modules/notification/index.js';
import { RankingModule } from './modules/ranking/index.js';
import { ReservationModule } from './modules/reservation/index.js';
import { VitalsModule } from './modules/vitals/index.js';
import { PlatformModule } from './platform/platform.module.js';

/**
 * The dispatch and routing engine: one deployable modular monolith (ADR-001).
 * Seven modules from the component view (SAD Figure 3, Table 7); the three
 * adapters are imported by the modules that use them.
 */
@Module({
  imports: [
    PlatformModule,
    AccessModule,
    VitalsModule,
    RankingModule,
    ReservationModule,
    FleetModule,
    NotificationModule,
    BreakglassAuditModule,
  ],
})
export class AppModule {}
