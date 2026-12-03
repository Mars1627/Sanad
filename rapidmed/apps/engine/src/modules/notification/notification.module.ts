import { Module } from '@nestjs/common';
import { FcmModule } from '../../adapters/fcm/index.js';
import { CommandsController } from './commands.controller.js';
import { EventsController } from './events.controller.js';
import { NotificationApi } from './notification.api.js';
import { OutboxRelay } from './outbox-relay.js';
import { SseHub } from './sse-hub.js';

/**
 * Notification (SAD Table 7). Owner: Omar.
 * Transactional outbox and its relay, the SSE hub for the web portal, and the command inbox.
 */
@Module({
  imports: [FcmModule],
  controllers: [EventsController, CommandsController],
  providers: [SseHub, NotificationApi, OutboxRelay],
  exports: [NotificationApi],
})
export class NotificationModule {}
