import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../platform/config.js';
import { RouteQuota } from './route-quota.js';
import { TravelTimes } from './travel-times.js';

/**
 * Routing adapter (owner: Omar, Feature 1): TravelTimePort over the Google Routes
 * API (ROUTES_BASE_URL https://routes.googleapis.com with ROUTES_API_KEY), or the fake
 * maps service in tests and when no key is set. ROUTES_METHOD picks the route matrix
 * or one computeRoutes call per hospital.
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
        method: config.routesMethod,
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
