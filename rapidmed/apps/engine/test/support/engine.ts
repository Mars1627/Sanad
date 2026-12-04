import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import { AppModule } from '../../src/app.module.js';
import { runMigrations } from '../../src/platform/db/migrate.js';
import { configureApp } from '../../src/platform/http/configure-app.js';

/** The integration tests need a PostgreSQL server; without DATABASE_URL they are skipped. */
export const hasDatabase = Boolean(process.env.DATABASE_URL);

export interface TestEngine {
  app: INestApplication;
  /** Base URL of the running engine, for example http://127.0.0.1:41234 */
  baseUrl: string;
  databaseUrl: string;
  close(): Promise<void>;
}

/**
 * Starts the whole engine, as main.ts does, against a new empty database made
 * for this test file only. The database is dropped again by close().
 * `env` sets extra settings (see src/platform/config.ts) for this engine only.
 */
export async function startTestEngine(env: Record<string, string> = {}): Promise<TestEngine> {
  const adminUrl = process.env.DATABASE_URL!;
  const name = `rapidmed_test_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  await adminQuery(adminUrl, `CREATE DATABASE ${name}`);
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const databaseUrl = url.toString();

  // Each test engine gets its own signing key for Sanad, outside the repository.
  const keys = mkdtempSync(join(tmpdir(), 'rapidmed-test-keys-'));
  const settings: Record<string, string> = {
    DATABASE_URL: databaseUrl,
    JWT_SECRET: 'test-secret',
    OUTBOX_POLL_MS: '50',
    SEED_DEMO_ACCOUNTS: 'true',
    SANAD_CLIENT_KEY_FILE: join(keys, 'sanad-client-key.json'),
    SANAD_CLIENT_JWKS_FILE: join(keys, 'sanad-client.jwks.json'),
    ...env,
  };
  const before = Object.fromEntries(Object.keys(settings).map((key) => [key, process.env[key]]));
  Object.assign(process.env, settings);
  await runMigrations(databaseUrl, () => undefined);

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ logger: ['error', 'warn'] });
  configureApp(app);
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address() as { port: number };
  // The engine has read its settings; put the environment back for the next test file.
  for (const [key, value] of Object.entries(before)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  process.env.DATABASE_URL = adminUrl;

  return {
    app,
    baseUrl: `http://127.0.0.1:${address.port}`,
    databaseUrl,
    async close() {
      await app.close();
      await adminQuery(adminUrl, `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    },
  };
}

async function adminQuery(adminUrl: string, sql: string): Promise<void> {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

/** Signs in a demo account and returns its token (and the events cookie, if any). */
export async function signIn(baseUrl: string, username: string): Promise<{ token: string; cookie: string | null }> {
  const response = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password: 'rapidmed-demo' }),
  });
  if (response.status !== 200) throw new Error(`Sign-in for ${username} failed: ${response.status}`);
  const body = (await response.json()) as { access_token: string };
  const setCookie = response.headers.get('set-cookie');
  return { token: body.access_token, cookie: setCookie ? setCookie.split(';')[0]! : null };
}

export function authorized(token: string, extra: Record<string, string> = {}): Record<string, string> {
  return { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...extra };
}
