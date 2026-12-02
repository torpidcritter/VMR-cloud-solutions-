import { randomBytes } from "node:crypto";

/**
 * Picks the database for a test file. By default an embedded, in-memory
 * Postgres (PGlite). With TEST_DATABASE_URL set (CI's "real Postgres" job,
 * or `npm run test:pg` locally) each test file gets its own fresh database on
 * that server, so the same hand-written SQL also runs against the server
 * version production uses, through the node-postgres driver.
 */
export async function pickTestDatabase() {
  delete process.env.PGLITE_DIR;
  const server = process.env.TEST_DATABASE_URL;
  if (!server) {
    process.env.DB_DRIVER = "pglite";
    delete process.env.DATABASE_URL;
    return;
  }
  const { default: pg } = await import("pg");
  const name = `vmr_test_${randomBytes(6).toString("hex")}`;
  const admin = new pg.Client({ connectionString: server });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE ${name}`);
  } finally {
    await admin.end();
  }
  const url = new URL(server);
  url.pathname = `/${name}`;
  process.env.DB_DRIVER = "postgres";
  process.env.DATABASE_URL = url.toString();
}
