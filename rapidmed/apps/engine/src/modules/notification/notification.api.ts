import { Injectable } from '@nestjs/common';
import { type OutboxEventInput, parseEvent } from '@rapidmed/contracts';
import type { Queryable } from '../../platform/db/database.js';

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
 * your change or not at all (transactional outbox, SAD Table 11). OutboxRelay then
 * sends it to the open portal streams, usually within half a second.
 */
@Injectable()
export class NotificationApi {
  /** Throws if the event has a field its type does not allow (IDs only, C8). */
  async enqueue(tx: Queryable, input: OutboxEventInput): Promise<void> {
    const event = parseEvent(input);
    await tx.query('INSERT INTO notify.outbox_event (type, subject_id, data) VALUES ($1, $2, $3)', [
      event.type,
      event.subject_id,
      event.data,
    ]);
  }
}
