/**
 * Break-glass and audit: the front door of this module. Owner: Marwan.
 * Other modules import from this file only, and never read the audit schema.
 */
export { BreakglassAuditApi, type OfflineSummaryRead } from './breakglass-audit.api.js';
export { BreakglassAuditModule } from './breakglass-audit.module.js';
