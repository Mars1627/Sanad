import { Module } from '@nestjs/common';
import { RouteQuota } from './route-quota.js';
import { RoutingAdapter } from './routing.adapter.js';
import { TRAVEL_TIME_PORT } from './travel-time.port.js';

/**
 * Routing adapter behind TravelTimePort (SAD Table 12). Owner: Omar (Feature 1).
 * To swap the maps provider (QAS-8), bind another class to TRAVEL_TIME_PORT here.
 */
@Module({
  providers: [RouteQuota, RoutingAdapter, { provide: TRAVEL_TIME_PORT, useExisting: RoutingAdapter }],
  exports: [TRAVEL_TIME_PORT],
})
export class RoutingModule {}
