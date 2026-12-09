/**
 * Team roles as people see them. A Super Admin can type any role name when
 * adding or editing a user ("Talent Lead", "HR Executive"); a new name is kept
 * for next time with the permissions ticked for it. Each one also "works like"
 * one of the four built-in roles, which decides what depends on the role
 * itself (who appears as a recruiter, Super Admin rules).
 *
 * Shared by the browser (the form) and the server (the authoritative check).
 */
import { ALL_PERMISSIONS, grantsFor, isPermission, ROLE_LABELS, ROLES, type Permission, type Role } from "@/lib/auth/permissions";

export const ROLE_HELP: Record<Role, string> = {
  super_admin: "Everything, including users, settings and deleting records.",
  recruiter: "Openings (incl. client names), applications, resumes, CSV export. Can view enquiries.",
  sales: "Enquiries (update), and view openings and applications. Can download resumes.",
  viewer: "Read-only: dashboard, openings, applications and enquiries. No resumes.",
};

export const ROLE_NAME_MAX = 60;
export const ROLE_DESCRIPTION_MAX = 200;

/** A role a user can be given: built-in, or one typed in earlier. */
export type RoleChoice = { id: string | null; name: string; access: Role; description: string; permissions: Permission[] };

export const tidyRoleName = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, ROLE_NAME_MAX + 1) : "");

export function builtInChoices(): RoleChoice[] {
  return ROLES.map((r) => ({ id: null, name: ROLE_LABELS[r], access: r, description: ROLE_HELP[r], permissions: grantsFor(r) }));
}

/** The built-in role a typed name means: its label ("Recruiter / HR") or its key ("recruiter"). */
export function builtInRoleFor(name: string): Role | null {
  const n = tidyRoleName(name).toLowerCase();
  return ROLES.find((r) => r === n || ROLE_LABELS[r].toLowerCase() === n) ?? null;
}

/** The known role a typed name means, or null when it's a new one. */
export function findRoleChoice(name: string, custom: readonly RoleChoice[]): RoleChoice | null {
  const builtIn = builtInRoleFor(name);
  if (builtIn) return builtInChoices().find((c) => c.access === builtIn)!;
  const n = tidyRoleName(name).toLowerCase();
  return custom.find((c) => c.name.toLowerCase() === n) ?? null;
}

export function roleNameError(name: string): string | undefined {
  if (name.length < 2) return "Type a role, or pick one from the list.";
  if (name.length > ROLE_NAME_MAX) return `Keep the role under ${ROLE_NAME_MAX} characters.`;
  if (!/[\p{L}\p{N}]/u.test(name)) return "Use letters or numbers in the role name.";
  return undefined;
}

/** The role name shown for a person. */
export function roleLabel(u: { role: Role; role_name?: string | null; roleName?: string | null }) {
  return u.role_name || u.roleName || ROLE_LABELS[u.role];
}

/** The permissions ticked for a role: known ones only, in a fixed order, always with the dashboard. */
export function cleanPermissions(raw: readonly unknown[]): Permission[] {
  const set = new Set(raw.filter(isPermission));
  set.add("dashboard.view");
  return ALL_PERMISSIONS.filter((p) => set.has(p));
}
