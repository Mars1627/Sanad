import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../platform/config.js';
import { RouteQuota } from './route-quota.js';
import { TravelTimes } from './travel-times.js';

/**
 * Routing adapter (owner: Omar, Feature 1): TravelTimePort over the Google Routes
 * route matrix, or the fake maps service in Compose and tests (ROUTES_BASE_URL).
 * The tactics are in TravelTimes: 1 km origin cells, 5 and 30 min cache, 1.5 s
 * time-out, circuit breaker with a 30 s probe, quota guard and the straight-line
 * fallback labelled "estimated" (ADR-004, QAS-2, QAS-3).
 */
@Injectable()
export class RoutingAdapter extends TravelTimes implements OnModuleDestroy {
  constructor(@Inject(APP_CONFIG) config: AppConfig, quota: RouteQuota) {
    const logger = new Logger('Routing');
    super({
      settings: {
        baseUrl: config.routesBaseUrl,
        apiKey: config.routesApiKey,
        timeoutMs: config.routesTimeoutMs,
        breakerFailures: config.routesBreakerFailures,
        probeMs: config.routesProbeMs,
        cacheFreshMs: config.routesCacheFreshMs,
        cacheMaxAgeMs: config.routesCacheMaxAgeMs,
      },
      quota,
      log: (message) => logger.warn(message),
    });
  }

  onModuleDestroy(): void {
    this.stop();
  }
}
