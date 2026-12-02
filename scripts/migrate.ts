/**
 * Deploy step: brings the database schema up to date before the new
 * deployment takes traffic. vercel.json runs it after `next build`, so a
 * failed build changes nothing and a failed migration fails the deploy
 * (the previous deployment keeps serving). Every migration only adds
 * things, so the previous code keeps working on the newer schema.
 *
 *   npm run db:migrate
 *
 * Skips (exit 0) when no database is configured, or when
 * SKIP_DB_MIGRATIONS=1 is set for that environment.
 */
import { connect, isDbConfigured, migrate } from "../src/lib/db/driver";

async function main() {
  const env = process.env.VERCEL_ENV ?? "local";
  if (process.env.SKIP_DB_MIGRATIONS === "1") {
    console.log(`[migrate] SKIP_DB_MIGRATIONS=1 (${env}): not touching the database.`);
    return;
  }
  if (!isDbConfigured()) {
    console.log(`[migrate] No DATABASE_URL (${env}): nothing to migrate.`);
    return;
  }
  const started = Date.now();
  const db = await connect();
  try {
    const r = await migrate(db);
    const took = `${Date.now() - started} ms`;
    if (r.applied.length) console.log(`[migrate] ${env}: schema ${r.from} → ${r.to}, applied ${r.applied.join(", ")} in ${took}.`);
    else console.log(`[migrate] ${env}: schema is current (version ${r.to}), checked in ${took}.`);
  } finally {
    await db.close?.();
  }
}

main().catch((err) => {
  console.error("[migrate] FAILED:", err instanceof Error ? err.message : err);
  console.error("[migrate] The database is unchanged for the migration that failed (each one runs in a transaction).");
  process.exit(1);
});
