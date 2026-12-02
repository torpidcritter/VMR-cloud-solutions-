import { MIGRATIONS } from "./migrations";

/**
 * Database connection and schema upgrades, without the "server-only" guard,
 * so the deploy step (scripts/migrate.ts) and the backup job can use them
 * outside Next.js. The app goes through client.ts.
 *
 * Drivers:
 * - Neon (production): DATABASE_URL, over Neon's HTTP driver.
 * - PGlite (local development, tests): DB_DRIVER=pglite, embedded Postgres,
 *   in memory or on disk when PGLITE_DIR is set.
 * - node-postgres (tests against a real Postgres server, self-hosting):
 *   DB_DRIVER=postgres with DATABASE_URL.
 */

export type Row = Record<string, unknown>;
export type Statement = { text: string; params?: unknown[] };
export type Db = {
  query<T = Row>(text: string, params?: unknown[]): Promise<T[]>;
  /** Runs the statements in one transaction: all of them apply, or none do. */
  tx(statements: Statement[]): Promise<Row[][]>;
  /** Closes the connection (scripts and tests only; the app keeps one open). */
  close?(): Promise<void>;
};

export class DbNotConfiguredError extends Error {}

export function databaseUrl() {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
}

export function isDbConfigured() {
  return process.env.DB_DRIVER === "pglite" || Boolean(databaseUrl());
}

/** Every driver may return Date objects for timestamps; the app works with ISO strings. */
function normalise<T>(rows: unknown[]): T[] {
  for (const row of rows as Record<string, unknown>[]) {
    for (const k in row) if (row[k] instanceof Date) row[k] = (row[k] as Date).toISOString();
  }
  return rows as T[];
}

export async function connect(): Promise<Db> {
  if (process.env.DB_DRIVER === "pglite") {
    const { PGlite } = await import("@electric-sql/pglite");
    const pg = new PGlite(process.env.PGLITE_DIR || undefined);
    return {
      async query<T>(text: string, params: unknown[] = []) {
        const res = await pg.query<T>(text, params);
        return normalise<T>(res.rows);
      },
      async tx(statements: Statement[]) {
        return pg.transaction(async (t) => {
          const out: Row[][] = [];
          for (const st of statements) out.push(normalise<Row>((await t.query<Row>(st.text, st.params ?? [])).rows));
          return out;
        });
      },
      close: () => pg.close(),
    };
  }
  const url = databaseUrl();
  if (!url) throw new DbNotConfiguredError("DATABASE_URL is not set");
  if (process.env.DB_DRIVER === "postgres") return connectNodePostgres(url);
  const { neon } = await import("@neondatabase/serverless");
  const sql = neon(url);
  return {
    async query<T>(text: string, params: unknown[] = []) {
      return normalise<T>((await sql.query(text, params)) as unknown[]);
    },
    async tx(statements: Statement[]) {
      if (!statements.length) return [];
      const results = (await sql.transaction(statements.map((st) => sql.query(st.text, st.params ?? [])))) as unknown[][];
      return results.map((r) => normalise<Row>(r));
    },
  };
}

async function connectNodePostgres(url: string): Promise<Db> {
  // Kept out of the bundle: only tests and self-hosted servers use it.
  const mod = "pg";
  const { default: pg } = (await import(/* webpackIgnore: true */ mod)) as typeof import("pg");
  // Return timestamps as Date and let normalise() format them, like the other drivers.
  const pool = new pg.Pool({ connectionString: url, max: 5 });
  return {
    async query<T>(text: string, params: unknown[] = []) {
      return normalise<T>((await pool.query(text, params)).rows);
    },
    async tx(statements: Statement[]) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const out: Row[][] = [];
        for (const st of statements) out.push(normalise<Row>((await client.query(st.text, st.params ?? [])).rows));
        await client.query("COMMIT");
        return out;
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

export type MigrationResult = { from: number; to: number; applied: number[] };

/**
 * Brings the schema up to date. Runs as a deploy step (scripts/migrate.ts),
 * and again, as a no-op check, when the app first connects.
 */
export async function migrate(db: Db): Promise<MigrationResult> {
  await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (version int PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
  const done = new Set((await db.query<{ version: number }>(`SELECT version FROM schema_migrations`)).map((r) => Number(r.version)));
  const from = done.size ? Math.max(...done) : 0;
  const applied: number[] = [];
  for (const m of MIGRATIONS) {
    if (done.has(m.version)) continue;
    if (m.version === 1) {
      // The original schema: every statement is idempotent.
      for (const statement of m.statements) await db.query(statement);
      await db.query(`INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING`, [m.version]);
      applied.push(m.version);
      continue;
    }
    // Later migrations apply atomically. If two servers race, the second one's
    // insert into schema_migrations fails, its transaction rolls back, and the
    // next attempt finds the migration already applied.
    await db.tx([...m.statements.map((text) => ({ text })), { text: `INSERT INTO schema_migrations (version) VALUES ($1)`, params: [m.version] }]);
    applied.push(m.version);
  }
  return { from, to: MIGRATIONS[MIGRATIONS.length - 1].version, applied };
}
