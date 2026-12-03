import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

/**
 * A small migration runner.
 *
 * Each module keeps its own SQL files in its folder, for example
 * src/modules/vitals/sql/0001_ingest.sql, because each module owns its
 * schema. At start the engine applies every file it has not applied yet,
 * in name order, and records it in public.rapidmed_migrations.
 *
 * Never edit a file that has already run; add a new one (0002_...).
 * To start again from an empty database: docker compose down -v
 */

interface MigrationFile {
  /** For example modules/vitals/0001_ingest.sql */
  id: string;
  path: string;
}

const LOCK_ID = 727001;

/** Finds the SQL files of every module and adapter, next to this file's src/ or dist/ folder. */
export async function findMigrationFiles(root = fileURLToPath(new URL('../../', import.meta.url))): Promise<MigrationFile[]> {
  const files: MigrationFile[] = [];
  for (const area of ['modules', 'adapters']) {
    const areaDir = join(root, area);
    if (!existsSync(areaDir)) continue;
    for (const part of (await readdir(areaDir)).sort()) {
      const sqlDir = join(areaDir, part, 'sql');
      if (!existsSync(sqlDir)) continue;
      for (const file of (await readdir(sqlDir)).filter((f) => f.endsWith('.sql')).sort()) {
        files.push({ id: `${area}/${part}/${file}`, path: join(sqlDir, file) });
      }
    }
  }
  return files;
}

export async function runMigrations(databaseUrl: string, log: (line: string) => void = console.log): Promise<string[]> {
  const files = await findMigrationFiles();
  const client = await connectWithRetry(databaseUrl, log);
  const applied: string[] = [];
  try {
    // Only one engine may migrate at a time.
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
    await client.query(
      'CREATE TABLE IF NOT EXISTS public.rapidmed_migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    const done = new Set(
      (await client.query<{ id: string }>('SELECT id FROM public.rapidmed_migrations')).rows.map((row) => row.id),
    );
    for (const file of files) {
      if (done.has(file.id)) continue;
      const sql = await readFile(file.path, 'utf8');
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO public.rapidmed_migrations (id) VALUES ($1)', [file.id]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file.id} failed: ${(error as Error).message}`);
      }
      applied.push(file.id);
      log(`Applied migration ${file.id}`);
    }
    return applied;
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]).catch(() => undefined);
    await client.end();
  }
}

/** The database may still be starting when the engine starts, so try for about 30 s. */
async function connectWithRetry(databaseUrl: string, log: (line: string) => void): Promise<pg.Client> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 15; attempt++) {
    const client = new pg.Client({ connectionString: databaseUrl });
    try {
      await client.connect();
      return client;
    } catch (error) {
      lastError = error;
      await client.end().catch(() => undefined);
      log(`Database not ready (attempt ${attempt} of 15), trying again in 2 s`);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
  throw lastError;
}
