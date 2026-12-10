/**
 * Engine settings, read once from environment variables.
 * docker-compose.yml sets them; .env.example lists them all.
 */
export interface AppConfig {
  port: number;
  /** Address to listen on: every interface (Docker), or 127.0.0.1 (RapidMed.exe). */
  host: string;
  databaseUrl: string;
  jwtSecret: string;
  /** Sign-in tokens last 12 hours and are not refreshed (SAD Section 4.1). */
  jwtTtlSeconds: number;
  /** Create the demo accounts and the 25 demo hospitals at start (README lists them). */
  seedDemoAccounts: boolean;
  /** How often Notification looks for new outbox events, in milliseconds. */
  outboxPollMs: number;
  /** Where the maps provider is: the fake maps service, or https://routes.googleapis.com. */
  routesBaseUrl: string;
  /** Google Maps API key, sent as X-Goog-Api-Key. Empty for the fake maps service. */
  routesApiKey: string | null;
  /**
   * How to ask for travel times: "matrix" (one route-matrix call, the default) or "routes"
   * (one computeRoutes call per hospital, for a Google key without the route matrix).
   */
  routesMethod: 'matrix' | 'routes';
  /** Give up on one route-matrix call after this long (ADR-004: 1.5 s). */
  routesTimeoutMs: number;
  /** This many failed calls in a row open the circuit breaker (ADR-004: 3). */
  routesBreakerFailures: number;
  /** While the breaker is open, one probe call this often (ADR-004: every 30 s). */
  routesProbeMs: number;
  /** A cached travel time this young is used without asking the provider (ADR-004: 5 min). */
  routesCacheFreshMs: number;
  /** Older cached times are kept this long, for the fallback only (ADR-004: 30 min). */
  routesCacheMaxAgeMs: number;
  /** Route-matrix elements a month that the plan allows (C5). */
  routesMonthlyElements: number;
  /** Stop calling the provider past this share of the monthly allowance (ADR-004: 90%). */
  routesQuotaShare: number;
  /** A held bed is kept until the expected arrival plus this long, then released (US-09, R-9). */
  holdGraceMs: number;
  /** How often expired holds are released, in milliseconds. */
  holdSweepMs: number;
  /** Where fake Sanad (or later real Sanad) is. */
  sanadBaseUrl: string;
  /** RapidMed's client_id at Sanad (SMART Backend Services). */
  sanadClientId: string;
  /** Sanad's token URL; also the "aud" of every client assertion RapidMed signs. */
  sanadTokenUrl: string;
  /** RapidMed's ML-DSA-65 private key for Sanad, made at first start. Never put it in git. */
  sanadClientKeyFile: string;
  /** Where the matching public key is written, as a JWK Set to register with Sanad. */
  sanadClientJwksFile: string;
  /** Give up on one Sanad request after this long (ADR-005: 2 s). */
  sanadTimeoutMs: number;
  /** Max FHIR requests sent to Sanad in any rolling 60 s window (ADR-005, QAS-6: 60). */
  sanadRateLimit: number;
  /** Out of sanadRateLimit, how many slots are reserved for break-glass requests (ADR-005: 3). */
  sanadBreakGlassSlots: number;
}

export const APP_CONFIG = Symbol('APP_CONFIG');

const DEV_JWT_SECRET = 'dev-only-secret-change-me';

/** HS256 needs a secret of at least 256 bits; that also keeps 128-bit strength against quantum search. */
const MIN_JWT_SECRET_BYTES = 32;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const jwtSecret = env.JWT_SECRET ?? DEV_JWT_SECRET;
  if (jwtSecret === DEV_JWT_SECRET && env.NODE_ENV === 'production') {
    console.warn('JWT_SECRET is not set: using the development secret. Set JWT_SECRET before any real use.');
  } else if (Buffer.byteLength(jwtSecret) < MIN_JWT_SECRET_BYTES && env.NODE_ENV === 'production') {
    console.warn(`JWT_SECRET is shorter than ${MIN_JWT_SECRET_BYTES} bytes. Use at least 32 random bytes, for example: openssl rand -base64 32`);
  }
  const sanadBaseUrl = env.SANAD_BASE_URL ?? 'http://localhost:4002';
  return {
    port: toInt(env.PORT, 3000),
    host: env.HOST || '0.0.0.0',
    databaseUrl: env.DATABASE_URL ?? 'postgres://rapidmed:rapidmed@localhost:5433/rapidmed',
    jwtSecret,
    jwtTtlSeconds: toInt(env.JWT_TTL_SECONDS, 12 * 60 * 60),
    seedDemoAccounts: (env.SEED_DEMO_ACCOUNTS ?? 'true') === 'true',
    outboxPollMs: toInt(env.OUTBOX_POLL_MS, 500),
    routesBaseUrl: env.ROUTES_BASE_URL ?? 'http://localhost:4001',
    routesApiKey: env.ROUTES_API_KEY || null,
    routesMethod: env.ROUTES_METHOD === 'routes' ? 'routes' : 'matrix',
    routesTimeoutMs: toInt(env.ROUTES_TIMEOUT_MS, 1500),
    routesBreakerFailures: toInt(env.ROUTES_BREAKER_FAILURES, 3),
    routesProbeMs: toInt(env.ROUTES_PROBE_MS, 30_000),
    routesCacheFreshMs: toInt(env.ROUTES_CACHE_FRESH_MS, 5 * 60_000),
    routesCacheMaxAgeMs: toInt(env.ROUTES_CACHE_MAX_AGE_MS, 30 * 60_000),
    routesMonthlyElements: toInt(env.ROUTES_MONTHLY_ELEMENTS, 5000),
    routesQuotaShare: toNumber(env.ROUTES_QUOTA_SHARE, 0.9),
    holdGraceMs: toInt(env.HOLD_GRACE_MS, 30 * 60_000),
    holdSweepMs: toInt(env.HOLD_SWEEP_MS, 30_000),
    sanadBaseUrl,
    sanadClientId: env.SANAD_CLIENT_ID ?? 'rapidmed-engine',
    sanadTokenUrl: env.SANAD_TOKEN_URL ?? `${sanadBaseUrl}/oauth/token`,
    sanadClientKeyFile: env.SANAD_CLIENT_KEY_FILE ?? '.keys/sanad-client-key.json',
    sanadClientJwksFile: env.SANAD_CLIENT_JWKS_FILE ?? '.keys/sanad-client.jwks.json',
    sanadTimeoutMs: toInt(env.SANAD_TIMEOUT_MS, 2000),
    sanadRateLimit: toInt(env.SANAD_RATE_LIMIT, 60),
    sanadBreakGlassSlots: toInt(env.SANAD_BREAK_GLASS_SLOTS, 3),
  };
}

function toInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toNumber(value: string | undefined, fallback: number): number {
  const parsed = Number.parseFloat(value ?? '');
  return Number.isFinite(parsed) ? parsed : fallback;
}
