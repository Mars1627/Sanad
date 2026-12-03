import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { type AmbulanceListResponse, PositionHeartbeat, ShortId } from '@rapidmed/contracts';
import { ZodPipe } from '../../platform/http/zod.pipe.js';
import { Roles } from '../access/index.js';

/**
 * Fleet tracking (SAD Table 7): positions, heartbeats and the 30 s connection-lost alert.
 * STUB: US-10 and US-12 wait until after Milestone 3. These endpoints answer with made-up data.
 */
@Controller('ambulances')
export class AmbulancesController {
  /** POST /api/v1/ambulances/{id}/positions (paramedic): a GPS heartbeat every 5 s. */
  @Roles('paramedic')
  @Post(':id/positions')
  @HttpCode(204)
  heartbeat(
    @Param('id', new ZodPipe(ShortId)) _ambulanceId: string,
    @Body(new ZodPipe(PositionHeartbeat)) _body: PositionHeartbeat,
  ): void {}

  /** GET /api/v1/ambulances (supervisor): every ambulance's status for the dispatch screen. */
  @Roles('supervisor')
  @Get()
  list(): AmbulanceListResponse {
    return {
      ambulances: ['amb-01', 'amb-02'].map((ambulanceId) => ({
        ambulance_id: ambulanceId,
        call_sign: ambulanceId.toUpperCase(),
        status: 'available',
        position: null,
        last_seen_at: null,
        connection_lost: false,
      })),
    };
  }
}
