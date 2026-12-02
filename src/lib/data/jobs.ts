import "server-only";
import { db } from "@/lib/db/client";
import { istToday } from "./constants";

/**
 * A ledger of scheduled work (job_runs). The cron route runs every hour; work
 * that should happen once a day claims the day first. The claim is one
 * atomic statement, so two overlapping runs can't both win it.
 */

/** True for exactly one caller per job per IST day. */
export async function claimDailyJob(job: string, today = istToday()) {
  const conn = await db();
  const rows = await conn.query<{ job: string }>(
    `INSERT INTO job_runs (job, last_run_on, ran_at) VALUES ($1, $2::date, now())
     ON CONFLICT (job) DO UPDATE SET last_run_on = EXCLUDED.last_run_on, ran_at = now()
       WHERE job_runs.last_run_on < EXCLUDED.last_run_on
     RETURNING job`,
    [job, today],
  );
  return rows.length === 1;
}

/** Stores what the last run did, for Settings and the health check. */
export async function recordJobResult(job: string, result: Record<string, unknown>, today = istToday()) {
  const conn = await db();
  await conn.query(
    `INSERT INTO job_runs (job, last_run_on, ran_at, result) VALUES ($1, $2::date, now(), $3::jsonb)
     ON CONFLICT (job) DO UPDATE SET ran_at = now(), result = EXCLUDED.result, last_run_on = GREATEST(job_runs.last_run_on, EXCLUDED.last_run_on)`,
    [job, today, JSON.stringify(result)],
  );
}

export type JobRun = { job: string; ran_at: string; result: Record<string, unknown> };

export async function jobRuns(): Promise<Record<string, JobRun>> {
  const conn = await db();
  const rows = await conn.query<JobRun>(`SELECT job, ran_at, result FROM job_runs`);
  return Object.fromEntries(rows.map((r) => [r.job, r]));
}

/** The hour in India (0–23), which decides when the morning reminders go out. */
export const istHour = (now = Date.now()) => new Date(now + 5.5 * 3600_000).getUTCHours();
