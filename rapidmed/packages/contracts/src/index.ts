/**
 * @rapidmed/contracts: the data shapes the engine, the paramedic app and the
 * web portal agree on, written once (zod schemas plus their TypeScript types).
 * They follow SAD Table 10 (REST endpoints), Table 11 (events) and Table 13 (errors).
 *
 * Change a shape here, in a pull request the other owners can see, never in one app only.
 */
export * from './common.js';
export * from './auth.js';
export * from './entries.js';
export * from './incoming.js';
export * from './reservations.js';
export * from './summaries.js';
export * from './commands.js';
export * from './fleet.js';
export * from './events.js';
export * from './health.js';
