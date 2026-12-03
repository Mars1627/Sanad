/**
 * Engine settings, read once from environment variables.
 * docker-compose.yml sets them; .env.example lists them all.
 */
export interface AppConfig {
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  /** Sign-in tokens last 12 hours and are not refreshed (SAD Section 4.1). */
  jwtTtlSeconds: number;
  /** Create the demo accounts at start (README lists them). */
  seedDemoAccounts: boolean;
  /** How often Notification looks for new outbox events, in milliseconds. */
  outboxPollMs: number;
  /** Where the fake maps service (or later Google Routes) is. */
  routesBaseUrl: string;
  /** Where fake Sanad (or later real Sanad) is. */
  sanadBaseUrl: string;
}

export const APP_CONFIG = Symbol('APP_CONFIG');

const DEV_JWT_SECRET = 'dev-only-secret-change-me';

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const jwtSecret = env.JWT_SECRET ?? DEV_JWT_SECRET;
  if (jwtSecret === DEV_JWT_SECRET && env.NODE_ENV === 'production') {
    console.warn('JWT_SECRET is not set: using the development secret. Set JWT_SECRET before any real use.');
  }
  return {
    port: toInt(env.PORT, 3000),
    databaseUrl: env.DATABASE_URL ?? 'postgres://rapidmed:rapidmed@localhost:5433/rapidmed',
    jwtSecret,
    jwtTtlSeconds: toInt(env.JWT_TTL_SECONDS, 12 * 60 * 60),
    seedDemoAccounts: (env.SEED_DEMO_ACCOUNTS ?? 'true') === 'true',
    outboxPollMs: toInt(env.OUTBOX_POLL_MS, 500),
    routesBaseUrl: env.ROUTES_BASE_URL ?? 'http://localhost:4001',
    sanadBaseUrl: env.SANAD_BASE_URL ?? 'http://localhost:4002',
  };
}

function toInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}
