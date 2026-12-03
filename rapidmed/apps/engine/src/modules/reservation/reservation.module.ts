import { Module } from '@nestjs/common';
import { NotificationModule } from '../notification/index.js';
import { DemoHospitalsSeeder } from './demo-hospitals.js';
import { HoldExpiry } from './hold-expiry.js';
import { HospitalsController } from './hospitals.controller.js';
import { ReservationApi } from './reservation.api.js';
import { ReservationRepository } from './reservation.repository.js';
import { ReservationService } from './reservation.service.js';
import { ReservationsController } from './reservations.controller.js';

/**
 * Reservation (SAD Table 7). Owner: Omar (Feature 1).
 * Capacity and atomic bed holds with idempotency keys (ADR-002); holds expire (US-09).
 */
@Module({
  imports: [NotificationModule],
  controllers: [ReservationsController, HospitalsController],
  providers: [ReservationRepository, ReservationService, ReservationApi, HoldExpiry, DemoHospitalsSeeder],
  exports: [ReservationApi],
})
export class ReservationModule {}
