/**
 * API and access control: the front door of this module. Owner: Omar.
 * Other modules import from this file only, never from the files beside it.
 */
export { AccessModule } from './access.module.js';
export { type AuthUser, canSeeHospital, CurrentUser, Public, Roles, UsesEventsCookie } from './decorators.js';
export { DEMO_ACCOUNTS, DEMO_PASSWORD } from './demo-accounts.js';
