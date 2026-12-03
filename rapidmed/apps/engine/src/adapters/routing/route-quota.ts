import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../platform/config.js';
import { Database } from '../../platform/db/database.js';
import type { QuotaGuard } from './travel-times.js';

/**
 * Quota guard (ADR-004 (f), C5): counts the route-matrix elements of each month in
 * routing.route_quota and refuses a call that would pass 90% of the plan, so the
 * engine falls back to cached and straight-line times instead of paying.
 * One SQL statement checks and counts together, so two engines cannot both pass it.
 */
@Injectable()
export class RouteQuota implements QuotaGuard {
  private readonly logger = new Logger('RouteQuota');
  private readonly limit: number;
  private warnedFor: string | null = null;

  constructor(
    private readonly db: Database,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    this.limit = Math.floor(config.routesMonthlyElements * config.routesQuotaShare);
  }

  async take(elements: number, now = new Date()): Promise<boolean> {
    const month = now.toISOString().slice(0, 7);
    if (elements <= 0) return true;
    if (elements > this.limit) return this.refuse(month);
    try {
      const { rowCount } = await this.db.query(
        `INSERT INTO routing.route_quota AS q (month, billed_elements) VALUES ($1, $2)
         ON CONFLICT (month) DO UPDATE
               SET billed_elements = q.billed_elements + EXCLUDED.billed_elements, updated_at = now()
             WHERE q.billed_elements + EXCLUDED.billed_elements <= $3
         RETURNING billed_elements`,
        [month, elements, this.limit],
      );
      return rowCount === 1 ? true : this.refuse(month);
    } catch (error) {
      // Without the database the engine cannot count, so it does not spend.
      this.logger.error(`Could not count route-matrix elements: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  private refuse(month: string): boolean {
    if (this.warnedFor !== month) {
      this.warnedFor = month;
      this.logger.warn(`The maps quota for ${month} is used up (${this.limit} elements): travel times are estimates until next month`);
    }
    return false;
  }
}
