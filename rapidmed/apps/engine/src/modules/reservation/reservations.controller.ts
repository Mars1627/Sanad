import { Body, Controller, Headers, HttpCode, Param, Post } from '@nestjs/common';
import { CreateReservationRequest, type Reservation, ShortId, Uuid } from '@rapidmed/contracts';
import { ProblemException, problems } from '../../platform/http/problem.js';
import { ZodPipe } from '../../platform/http/zod.pipe.js';
import { type AuthUser, CurrentUser, Roles } from '../access/index.js';
import { ReservationService } from './reservation.service.js';

const BED_WORDS = { resuscitation: 'resuscitation bay', icu: 'ICU bed', general: 'general bed' } as const;

@Controller('reservations')
export class ReservationsController {
  constructor(private readonly reservations: ReservationService) {}

  /**
   * POST /api/v1/reservations (paramedic, online only). US-05, ASR-1, QAS-4.
   * Needs an Idempotency-Key header (a UUID), so a retry gets the first answer instead
   * of a second hold. Answers 201 with the hold, or 409 NO_BED with next_best_hospital.
   */
  @Roles('paramedic')
  @Post()
  @HttpCode(201)
  async create(
    @Body(new ZodPipe(CreateReservationRequest)) body: CreateReservationRequest,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @CurrentUser() user: AuthUser,
  ): Promise<Reservation> {
    if (!Uuid.safeParse(idempotencyKey).success) {
      throw problems.validation([{ path: 'Idempotency-Key', message: 'Send a UUID in the Idempotency-Key header' }]);
    }
    const result = await this.reservations.hold(body, idempotencyKey!, { user_id: user.user_id, ambulance_id: user.ambulance_id });
    if (result.outcome === 'reserved') return result.reservation;

    // Dynamic view 2: "no bed" is stored under the key; the answer adds the next-best hospital from Ranking.
    const next = await this.reservations.nextBest(body);
    throw new ProblemException(409, {
      code: 'NO_BED',
      title: 'No bed left',
      detail: `${result.hospital_name} has no free ${BED_WORDS[body.bed_type]} now.${next ? ` Next best: ${next.name}.` : ''}`,
      next_best_hospital: next,
    });
  }

  /** POST /api/v1/reservations/{id}/release (paramedic of the crew that holds it): give the bed back. */
  @Roles('paramedic')
  @Post(':id/release')
  @HttpCode(200)
  release(@Param('id', new ZodPipe(ShortId)) reservationId: string, @CurrentUser() user: AuthUser): Promise<Reservation> {
    return this.reservations.release(reservationId, { user_id: user.user_id, ambulance_id: user.ambulance_id });
  }
}
