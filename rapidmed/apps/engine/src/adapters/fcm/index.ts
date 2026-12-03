/** FCM adapter: the front door. Only adapters may call outside services. */
export { FcmModule } from './fcm.module.js';
export { PUSH_PORT, type PushPort, type WakeUp } from './push.port.js';
