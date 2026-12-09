import "server-only";
import { cache } from "react";
import { db, isDbConfigured } from "@/lib/db/client";
import { defaultSiteRoles, parseSiteRoles, type SiteRoles } from "@/lib/site-roles";

/**
 * The website's role lists, kept in the settings table under 'roles'.
 * Until someone saves them in the admin panel, the built-in lists are used.
 * A stored list that no longer passes the checks (a hand edit, an older
 * format) falls back to the built-in lists rather than breaking the site.
 */
export const getSiteRoles = cache(async (): Promise<SiteRoles> => {
  if (!isDbConfigured()) return defaultSiteRoles();
  try {
    const conn = await db();
    const [row] = await conn.query<{ value: unknown }>(`SELECT value FROM settings WHERE key = 'roles'`);
    if (!row) return defaultSiteRoles();
    const { data, errors } = parseSiteRoles(row.value);
    if (Object.keys(errors).length) {
      console.error("[site-roles] stored list is invalid, using the built-in one", Object.keys(errors).slice(0, 5));
      return defaultSiteRoles();
    }
    return data;
  } catch (err) {
    console.error("[site-roles] read failed", err instanceof Error ? err.message : err);
    return defaultSiteRoles();
  }
});

/** True once the lists have been saved from the admin panel. */
export async function siteRolesCustomised(): Promise<boolean> {
  if (!isDbConfigured()) return false;
  const conn = await db();
  const [row] = await conn.query<{ n: number }>(`SELECT count(*)::int AS n FROM settings WHERE key = 'roles'`);
  return (row?.n ?? 0) > 0;
}

export async function saveSiteRoles(value: SiteRoles) {
  const conn = await db();
  await conn.query(
    `INSERT INTO settings (key, value, updated_at) VALUES ('roles', $1::jsonb, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [JSON.stringify(value)],
  );
}

