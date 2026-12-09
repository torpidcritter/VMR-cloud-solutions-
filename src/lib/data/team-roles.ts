import "server-only";
import { db } from "@/lib/db/client";
import { grantsFor, isRole, type Permission, type Role } from "@/lib/auth/permissions";
import { cleanPermissions, findRoleChoice, ROLE_DESCRIPTION_MAX, roleNameError, tidyRoleName, type RoleChoice } from "@/lib/team-roles";

export type TeamRole = RoleChoice & { id: string; people: number; active_people: number };

export async function listTeamRoles(): Promise<TeamRole[]> {
  const conn = await db();
  return conn.query<TeamRole>(
    `SELECT tr.id, tr.name, tr.access, tr.description, tr.permissions,
            count(u.id)::int AS people, count(u.id) FILTER (WHERE u.active)::int AS active_people
       FROM team_roles tr LEFT JOIN admin_users u ON u.team_role_id = tr.id
      GROUP BY tr.id ORDER BY lower(tr.name)`,
  );
}

export type ResolvedRole = { role: Role; teamRoleId: string | null; name: string; created: boolean };

/**
 * Turns what was typed in the Role box into a role. A built-in name or a role
 * typed in before is used as it is; a new name needs `access` (the built-in
 * role it works like) and the permissions ticked for it, and is saved as a
 * team role for next time. With no permissions sent, it gets those of `access`.
 */
export async function resolveRole(
  typed: string,
  access: unknown,
  description: unknown,
  userId: string,
  permissions?: readonly unknown[],
): Promise<{ ok: true; value: ResolvedRole } | { ok: false; errors: Record<string, string> }> {
  const name = tidyRoleName(typed);
  const nameErr = roleNameError(name);
  if (nameErr) return { ok: false, errors: { role: nameErr } };
  const known = findRoleChoice(name, await listTeamRoles());
  if (known) return { ok: true, value: { role: known.access, teamRoleId: known.id, name: known.name, created: false } };
  if (!isRole(access)) return { ok: false, errors: { access: `"${name}" is a new role. Choose which role it works like.` } };
  const conn = await db();
  // Two people adding the same new role at once both end up with the one row.
  const [row] = await conn.query<{ id: string; access: Role; name: string; created: boolean }>(
    `WITH ins AS (
       INSERT INTO team_roles (name, access, description, created_by, permissions) VALUES ($1, $2, $3, $4, $5::text[])
       ON CONFLICT (lower(name)) DO NOTHING RETURNING id, access, name, true AS created
     )
     SELECT * FROM ins
     UNION ALL SELECT id, access, name, false FROM team_roles WHERE lower(name) = lower($1) AND NOT EXISTS (SELECT 1 FROM ins)`,
    [name, access, typeof description === "string" ? description.trim().slice(0, ROLE_DESCRIPTION_MAX) : "", userId, cleanPermissions(permissions?.length ? permissions : grantsFor(access))],
  );
  return { ok: true, value: { role: row.access, teamRoleId: row.id, name: row.name, created: row.created } };
}

export async function getTeamRole(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const conn = await db();
  const [row] = await conn.query<TeamRole>(
    `SELECT tr.id, tr.name, tr.access, tr.description, tr.permissions,
            count(u.id)::int AS people, count(u.id) FILTER (WHERE u.active)::int AS active_people
       FROM team_roles tr LEFT JOIN admin_users u ON u.team_role_id = tr.id WHERE tr.id = $1 GROUP BY tr.id`,
    [id],
  );
  return row ?? null;
}

/**
 * Renames a team role or changes its access. Everyone holding it gets the new
 * access; their ids are returned so the caller can end their sessions.
 */
export async function updateTeamRole(id: string, input: { name: string; access: Role; description: string; permissions: Permission[] }) {
  const conn = await db();
  const [, moved] = await conn.tx([
    { text: `UPDATE team_roles SET name = $2, access = $3, description = $4, permissions = $5::text[], updated_at = now() WHERE id = $1`, params: [id, input.name, input.access, input.description, input.permissions] },
    { text: `UPDATE admin_users SET role = $2, updated_at = now() WHERE team_role_id = $1 AND role <> $2 RETURNING id`, params: [id, input.access] },
  ]);
  return (moved as { id: string }[]).map((r) => r.id);
}

/** Deletes a team role nobody holds. Returns false when someone still has it. */
export async function deleteTeamRole(id: string) {
  const conn = await db();
  const rows = await conn.query<{ id: string }>(`DELETE FROM team_roles WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM admin_users WHERE team_role_id = $1) RETURNING id`, [id]);
  return rows.length > 0;
}

/** Active Super Admins other than those holding the given team role. */
export async function activeSuperAdminsOutside(teamRoleId: string) {
  const conn = await db();
  const [r] = await conn.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM admin_users WHERE role = 'super_admin' AND active AND team_role_id IS DISTINCT FROM $1`,
    [teamRoleId],
  );
  return r.n;
}
