import "server-only";
import { connect, migrate, type Db } from "./driver";
import { log } from "@/lib/log";

/**
 * Database access for the website and the admin panel (see driver.ts for the
 * drivers). On Vercel the schema is upgraded by the deploy step
 * (scripts/migrate.ts, run by vercel.json's buildCommand), so the check here
 * finds nothing to do. Local development, tests and self-hosted servers
 * still get a freshly connected database set up on first use.
 */

export { DbNotConfiguredError, isDbConfigured } from "./driver";
export type { Db, Row, Statement } from "./driver";

type Global = typeof globalThis & { __vmrDb?: Promise<Db> };
const g = globalThis as Global;

/** The shared connection, with the schema guaranteed up to date. */
export function db(): Promise<Db> {
  if (!g.__vmrDb) {
    g.__vmrDb = connect().then(async (conn) => {
      const r = await migrate(conn);
      // On Vercel the deploy step should have done this; say so if it didn't.
      if (r.applied.length && process.env.VERCEL) log("warn", "db.migrated_at_runtime", { from: r.from, to: r.to, applied: r.applied });
      return conn;
    });
    g.__vmrDb.catch(() => {
      g.__vmrDb = undefined;
    });
  }
  return g.__vmrDb;
}

/** Test helper: forget the connection so the next call starts fresh. */
export function resetDbForTests() {
  g.__vmrDb = undefined;
}
