import { Injectable, Logger } from '@nestjs/common';
import { type OutboxEventInput, parseEvent } from '@rapidmed/contracts';
import type { Queryable } from '../../platform/db/database.js';
import { SseHub } from './sse-hub.js';

/**
 * What other modules may ask of Notification (exported from index.ts).
 *
 *   await notifications.enqueue(tx, {
 *     type: 'reservation.changed',
 *     subject_id: reservationId,
 *     data: { reservation_id, hospital_id, incident_id, status: 'held' },
 *   });
 *
 * Pass the transaction you are already in, so the event is saved together with
 * your change or not at all (transactional outbox, ADR-007).
 */
@Injectable()
export class NotificationApi {
  private readonly logger = new Logger('Notification');
  private nextId = 1;

  constructor(private readonly hub: SseHub) {}

  /**
   * STUB: sends the event to open portal streams at once and keeps nothing.
   * Feature 3 writes it to the outbox table inside `tx` instead.
   */
  async enqueue(_tx: Queryable, input: OutboxEventInput): Promise<void> {
    const event = parseEvent(input);
    const delivered = this.hub.publish({ ...event, event_id: String(this.nextId++) });
    this.logger.debug(`${event.type} ${event.subject_id} sent to ${delivered} stream(s)`);
  }
}
