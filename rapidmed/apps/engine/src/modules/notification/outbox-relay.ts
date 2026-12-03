import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { type LiveEvent, parseEvent } from '@rapidmed/contracts';
import { APP_CONFIG, type AppConfig } from '../../platform/config.js';
import { Database } from '../../platform/db/database.js';
import { SseHub } from './sse-hub.js';

interface OutboxRow {
  event_id: string;
  type: string;
  subject_id: string;
  data: unknown;
}

const BATCH = 100;

/**
 * Outbox relay (SAD Table 7, Notification): every OUTBOX_POLL_MS (500 ms by default)
 * it sends the waiting events to the open portal streams, oldest first, and then
 * removes them (SAD Table 8: "removed after publishing").
 *
 * If the engine stops between sending and removing, an event is sent twice after
 * the restart. That is harmless: an event only tells the portal to load its view again.
 */
@Injectable()
export class OutboxRelay implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('OutboxRelay');
  private timer: NodeJS.Timeout | null = null;
  private current: Promise<unknown> | null = null;
  private stopped = false;

  constructor(
    private readonly db: Database,
    private readonly hub: SseHub,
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

  /** Sends every waiting event once. Returns how many it sent. */
  async relayOnce(): Promise<number> {
    let sent = 0;
    for (;;) {
      const { rows } = await this.db.query<OutboxRow>(
        `SELECT event_id, type, subject_id, data FROM notify.outbox_event ORDER BY event_id LIMIT ${BATCH}`,
      );
      for (const row of rows) {
        const event = toLiveEvent(row);
        if (event) this.hub.publish(event);
        else this.logger.error(`Outbox event ${row.event_id} (${row.type}) does not match its contract; removed without sending`);
      }
      if (rows.length > 0) {
        await this.db.query('DELETE FROM notify.outbox_event WHERE event_id = ANY($1::bigint[])', [rows.map((row) => row.event_id)]);
      }
      sent += rows.length;
      if (rows.length < BATCH) return sent;
    }
  }

  private scheduleNext(): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.current = this.relayOnce()
        .catch((error: unknown) => {
          if (!this.stopped) this.logger.error(`Could not relay events: ${error instanceof Error ? error.message : String(error)}`);
        })
        .finally(() => {
          this.current = null;
          this.scheduleNext();
        });
    }, this.config.outboxPollMs);
    this.timer.unref();
  }
}

function toLiveEvent(row: OutboxRow): LiveEvent | null {
  try {
    const event = parseEvent(row);
    return { ...event, event_id: row.event_id };
  } catch {
    return null;
  }
}
