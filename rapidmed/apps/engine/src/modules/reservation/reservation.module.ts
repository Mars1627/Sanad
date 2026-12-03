import { Module } from '@nestjs/common';
import { NotificationModule } from '../notification/index.js';
import { HospitalsController } from './hospitals.controller.js';
import { ReservationApi } from './reservation.api.js';
import { ReservationService } from './reservation.service.js';
import { ReservationsController } from './reservations.controller.js';

/**
 * Reservation (SAD Table 7). Owner: Ziad.
 * Capacity and atomic bed holds with idempotency keys; moves holds on override.
 */
@Module({
  imports: [NotificationModule],
  controllers: [ReservationsController, HospitalsController],
  providers: [ReservationService, ReservationApi],
  exports: [ReservationApi],
})
export class ReservationModule {}
