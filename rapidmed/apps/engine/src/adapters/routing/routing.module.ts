import { Module } from '@nestjs/common';
import { RoutingAdapter } from './routing.adapter.js';
import { TRAVEL_TIME_PORT } from './travel-time.port.js';

/**
 * Routing adapter behind TravelTimePort (SAD Table 12). Owner: Ziad.
 * To swap the maps provider (QAS-8), bind another class to TRAVEL_TIME_PORT here.
 */
@Module({
  providers: [{ provide: TRAVEL_TIME_PORT, useClass: RoutingAdapter }],
  exports: [TRAVEL_TIME_PORT],
})
export class RoutingModule {}
