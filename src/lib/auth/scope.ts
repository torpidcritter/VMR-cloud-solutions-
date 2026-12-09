import "server-only";
import { cache } from "react";
import { currentAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db/client";
import { getSettings } from "@/lib/data/settings";

/**
 * Record-level access for recruiters (audit M-13).
 *
 * When Settings → "Recruiters see only their own candidates and applications"
 * is on, a recruiter sees an application only if it is:
 *   - assigned to them,
 *   - on a job opening they are a recruiter for, or
 *   - not yet claimed: no recruiter assigned and no opening (new CV uploads and
 *     general Careers applications), so new arrivals can still be picked up.
 * A recruiter sees a candidate they own, or one with at least one application
 * they can see. Super Admins, Sales and Viewers are not affected.
 *
 * The check lives in the data layer, so every list, search, detail page,
 * download and export that reads through it is covered. Outside a signed-in
 * request (the hourly job, public forms, tests) there is no scope.
 */
export const ownRecordsScope = cache(async (): Promise<string | null> => {
  let me;
  try {
    me = await currentAdmin();
  } catch {
    return null;
  }
  if (!me || me.role !== "recruiter") return null;
  const settings = await getSettings();
  return settings.recruitersOwnRecordsOnly ? me.id : null;
});

/** SQL: can user `$n` see application alias `a`? */
export function applicationVisibleSql(a: string, n: number) {
  return `(${a}.assigned_to = $${n}
    OR (${a}.opening_id IS NOT NULL AND EXISTS (SELECT 1 FROM opening_recruiters scope_r WHERE scope_r.opening_id = ${a}.opening_id AND scope_r.user_id = $${n}))
    OR (${a}.assigned_to IS NULL AND ${a}.opening_id IS NULL))`;
}

/** SQL: can user `$n` see candidate alias `c`? */
export function candidateVisibleSql(c: string, n: number) {
  return `(${c}.owner_id = $${n} OR EXISTS (SELECT 1 FROM applications scope_a WHERE scope_a.candidate_id = ${c}.id AND ${applicationVisibleSql("scope_a", n)}))`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True if the signed-in user may see this application (always true without a scope). */
export async function canSeeApplication(id: string) {
  const scope = await ownRecordsScope();
  if (!scope) return true;
  if (!UUID.test(id)) return false;
  const conn = await db();
  return (await conn.query(`SELECT 1 FROM applications a WHERE a.id = $1 AND ${applicationVisibleSql("a", 2)}`, [id, scope])).length > 0;
}

/** True if the signed-in user may see this candidate (always true without a scope). */
export async function canSeeCandidate(id: string) {
  const scope = await ownRecordsScope();
  if (!scope) return true;
  if (!UUID.test(id)) return false;
  const conn = await db();
  return (await conn.query(`SELECT 1 FROM candidates c WHERE c.id = $1 AND ${candidateVisibleSql("c", 2)}`, [id, scope])).length > 0;
}

/** Keeps only the application ids the signed-in user may see (bulk actions, ZIP downloads). */
export async function visibleApplicationIds(ids: string[]) {
  const scope = await ownRecordsScope();
  if (!scope || !ids.length) return ids;
  const conn = await db();
  const rows = await conn.query<{ id: string }>(`SELECT a.id FROM applications a WHERE a.id = ANY($1::uuid[]) AND ${applicationVisibleSql("a", 2)}`, [
    ids.filter((v) => UUID.test(v)),
    scope,
  ]);
  const ok = new Set(rows.map((r) => r.id));
  return ids.filter((v) => ok.has(v));
}

/** Keeps only the candidate ids the signed-in user may see. */
export async function visibleCandidateIds(ids: string[]) {
  const scope = await ownRecordsScope();
  if (!scope || !ids.length) return ids;
  const conn = await db();
  const rows = await conn.query<{ id: string }>(`SELECT c.id FROM candidates c WHERE c.id = ANY($1::uuid[]) AND ${candidateVisibleSql("c", 2)}`, [
    ids.filter((v) => UUID.test(v)),
    scope,
  ]);
  const ok = new Set(rows.map((r) => r.id));
  return ids.filter((v) => ok.has(v));
}
