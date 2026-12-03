import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { DestinationsRequest, type DestinationsResponse } from '@rapidmed/contracts';
import { ZodPipe } from '../../platform/http/zod.pipe.js';
import { Roles } from '../access/index.js';
import { RankingService } from './ranking.service.js';

@Controller('destinations')
export class DestinationsController {
  constructor(private readonly ranking: RankingService) {}

  /** POST /api/v1/destinations (paramedic): the top 3 hospitals, flagged "estimated" on fallback. US-03, ASR-4. */
  @Roles('paramedic')
  @Post()
  @HttpCode(200)
  rank(@Body(new ZodPipe(DestinationsRequest)) body: DestinationsRequest): Promise<DestinationsResponse> {
    return this.ranking.rank(body);
  }
}
