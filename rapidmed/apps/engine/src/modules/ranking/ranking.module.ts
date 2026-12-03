import { Module } from '@nestjs/common';
import { RoutingModule } from '../../adapters/routing/index.js';
import { ReservationModule } from '../reservation/index.js';
import { DestinationsController } from './destinations.controller.js';
import { RankingService } from './ranking.service.js';

/**
 * Ranking (SAD Table 7). Owner: Ziad.
 * Orders hospitals by free beds and travel time; uses Reservation and the Routing adapter.
 */
@Module({
  imports: [ReservationModule, RoutingModule],
  controllers: [DestinationsController],
  providers: [RankingService],
})
export class RankingModule {}
