import { Controller, Get, Header, Param } from '@nestjs/common';
import { type IncomingResponse, ShortId } from '@rapidmed/contracts';
import { problems } from '../../platform/http/problem.js';
import { ZodPipe } from '../../platform/http/zod.pipe.js';
import { type AuthUser, canSeeHospital, CurrentUser, Roles } from '../access/index.js';
import { ReservationApi } from '../reservation/index.js';
import { buildIncomingList, READINGS_PER_PATIENT } from './incoming-list.js';
import { IngestRepository } from './ingest.repository.js';

@Controller('hospitals')
export class IncomingController {
  constructor(
    private readonly reservations: ReservationApi,
    private readonly repository: IngestRepository,
  ) {}

  /**
   * GET /api/v1/hospitals/{id}/incoming (coordinator of that hospital, or supervisor). US-07.
   * Who is coming (from Reservation), with each case's triage level and latest vital signs.
   * The portal calls it again whenever a live event says something changed.
   */
  @Roles('coordinator', 'supervisor')
  @Get(':id/incoming')
  @Header('Cache-Control', 'no-store')
  async incoming(@Param('id', new ZodPipe(ShortId)) hospitalId: string, @CurrentUser() user: AuthUser): Promise<IncomingResponse> {
    if (!canSeeHospital(user, hospitalId)) throw problems.forbidden('You can only see your own hospital.');
    const coming = await this.reservations.whoIsComing(hospitalId);
    const incidentIds = [...new Set(coming.map((reservation) => reservation.incident_id))];
    const [incidents, vitals] = await Promise.all([
      this.repository.incidents(incidentIds),
      this.repository.latestVitals(incidentIds, READINGS_PER_PATIENT),
    ]);
    return buildIncomingList(hospitalId, coming, incidents, vitals, new Date());
  }
}
