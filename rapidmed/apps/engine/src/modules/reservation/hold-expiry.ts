import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../platform/config.js';
import { ReservationService } from './reservation.service.js';

/**
 * Releases holds whose time is up, every HOLD_SWEEP_MS (30 s by default).
 * A hold lasts until the expected arrival plus HOLD_GRACE_MS (30 min), so a bed is
 * never held forever by a crew that went elsewhere (US-09, R-9; the SAD planned
 * this for after Milestone 3).
 */
@Injectable()
export class HoldExpiry implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('HoldExpiry');
  private timer: NodeJS.Timeout | null = null;
  private current: Promise<unknown> | null = null;
  private stopped = false;

  constructor(
    private readonly reservations: ReservationService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    this.scheduleNext();
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    await this.current;
  }

  private scheduleNext(): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.current = this.reservations
        .expireDue()
        .then((count) => {
          if (count > 0) this.logger.log(`Released ${count} expired hold${count === 1 ? '' : 's'}`);
        })
        .catch((error: unknown) => {
          if (!this.stopped) this.logger.error(`Could not release expired holds: ${error instanceof Error ? error.message : String(error)}`);
        })
        .finally(() => {
          this.current = null;
          this.scheduleNext();
        });
    }, this.config.holdSweepMs);
    this.timer.unref();
  }
}
