import { Controller, Get, Header, Param } from '@nestjs/common';
import { type IncomingResponse, ShortId } from '@rapidmed/contracts';
import { problems } from '../../platform/http/problem.js';
import { ZodPipe } from '../../platform/http/zod.pipe.js';
import { type AuthUser, canSeeHospital, CurrentUser, Roles } from '../access/index.js';
import { ReservationApi } from '../reservation/index.js';

@Controller('hospitals')
export class IncomingController {
  constructor(private readonly reservations: ReservationApi) {}

  /**
   * GET /api/v1/hospitals/{id}/incoming (coordinator of that hospital, or supervisor). US-07.
   * STUB: lists who is coming with no vital signs. Feature 3 adds each case's latest vital signs.
   */
  @Roles('coordinator', 'supervisor')
  @Get(':id/incoming')
  @Header('Cache-Control', 'no-store')
  async incoming(@Param('id', new ZodPipe(ShortId)) hospitalId: string, @CurrentUser() user: AuthUser): Promise<IncomingResponse> {
    if (!canSeeHospital(user, hospitalId)) throw problems.forbidden('You can only see your own hospital.');
    const coming = await this.reservations.whoIsComing(hospitalId);
    return {
      hospital_id: hospitalId,
      generated_at: new Date().toISOString(),
      patients: coming.map((r) => ({
        incident_id: r.incident_id,
        ambulance_id: null,
        reservation_id: r.reservation_id,
        reservation_status: r.status,
        bed_type: r.bed_type,
        eta: r.eta,
        eta_estimated: r.eta_estimated,
        triage_level: null,
        opened_at: null,
        handed_over_at: null,
        vitals: [],
      })),
    };
  }
}
