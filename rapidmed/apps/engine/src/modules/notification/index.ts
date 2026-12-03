/**
 * Notification: the front door of this module. Owner: Omar.
 * Other modules call NotificationApi.enqueue(tx, event) to send a live event.
 */
export { NotificationApi } from './notification.api.js';
export { NotificationModule } from './notification.module.js';
