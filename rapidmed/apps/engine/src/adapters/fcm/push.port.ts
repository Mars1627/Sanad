/**
 * PushPort (SAD Table 12): how Notification wakes an ambulance tablet.
 * A wake-up carries the event type and the command ID only, never patient data (C8).
 */
export interface WakeUp {
  event_type: 'command.sent';
  command_id: string;
}

export interface PushPort {
  wake(registrationToken: string, message: WakeUp): Promise<void>;
}

/** Inject with @Inject(PUSH_PORT). */
export const PUSH_PORT = Symbol('PushPort');
