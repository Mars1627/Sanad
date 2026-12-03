import { Body, Controller, Headers, HttpCode, Param, Post } from '@nestjs/common';
import { CreateReservationRequest, type Reservation, ShortId, Uuid } from '@rapidmed/contracts';
import { problems } from '../../platform/http/problem.js';
import { ZodPipe } from '../../platform/http/zod.pipe.js';
import { Roles } from '../access/index.js';
import { ReservationService } from './reservation.service.js';

@Controller('reservations')
export class ReservationsController {
  constructor(private readonly reservations: ReservationService) {}

  /**
   * POST /api/v1/reservations (paramedic, online only). ASR-1, QAS-4.
   * Needs an Idempotency-Key header, so a retry returns the first answer instead of a second hold.
   * Answers 201, or 409 NO_BED with next_best_hospital (Feature 1).
   */
  @Roles('paramedic')
  @Post()
  @HttpCode(201)
  create(
    @Body(new ZodPipe(CreateReservationRequest)) body: CreateReservationRequest,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<Reservation> {
    if (!Uuid.safeParse(idempotencyKey).success) {
      throw problems.validation([{ path: 'Idempotency-Key', message: 'Send a UUID in the Idempotency-Key header' }]);
    }
    return this.reservations.hold(body, idempotencyKey!);
  }

  /** POST /api/v1/reservations/{id}/release (paramedic): give the bed back (after Milestone 3). */
  @Roles('paramedic')
  @Post(':id/release')
  @HttpCode(200)
  release(@Param('id', new ZodPipe(ShortId)) reservationId: string): Promise<Reservation> {
    return this.reservations.release(reservationId);
  }
}
