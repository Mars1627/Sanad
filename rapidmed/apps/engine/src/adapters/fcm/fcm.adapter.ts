import { Injectable, Logger } from '@nestjs/common';
import type { PushPort, WakeUp } from './push.port.js';

/**
 * FCM adapter.
 *
 * STUB: logs the wake-up instead of sending it. Override delivery (US-11)
 * waits until after Milestone 3; then this calls Firebase Cloud Messaging with
 * a data-only message, TTL 10 s and high urgency (ADR-007).
 */
@Injectable()
export class FcmAdapter implements PushPort {
  private readonly logger = new Logger('FcmAdapter');

  async wake(registrationToken: string, message: WakeUp): Promise<void> {
    this.logger.log(`(stub) wake-up ${message.event_type} ${message.command_id} to ${registrationToken.slice(0, 8)}...`);
  }
}
