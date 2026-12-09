"use server";

import { revalidatePath } from "next/cache";
import { assertAdmin, endAllSessions } from "@/lib/auth/session";
import { isRole, PERMISSION_GROUPS, ROLE_LABELS, type Role } from "@/lib/auth/permissions";
import { temporaryPassword } from "@/lib/auth/password";
import { countActiveSuperAdmins, createAdmin, DuplicateEmailError, getAdmin, setPassword, updateAdmin } from "@/lib/data/users";
import { logActivity } from "@/lib/data/activity";
import { activeSuperAdminsOutside, deleteTeamRole, getTeamRole, listTeamRoles, resolveRole, updateTeamRole } from "@/lib/data/team-roles";
import { builtInRoleFor, cleanPermissions, findRoleChoice, ROLE_DESCRIPTION_MAX, roleNameError, tidyRoleName } from "@/lib/team-roles";
import type { ActionState } from "@/components/admin/forms";

const s = (v: FormDataEntryValue | null, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");

const PERMISSION_LABEL = Object.fromEntries(PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => [i.key, i.label])));

function permissionChanges(before: readonly string[], after: readonly string[]) {
  const added = after.filter((p) => !before.includes(p)).map((p) => PERMISSION_LABEL[p] ?? p);
  const removed = before.filter((p) => !after.includes(p)).map((p) => PERMISSION_LABEL[p] ?? p);
  return [added.length ? `can now: ${added.join(", ")}` : "", removed.length ? `no longer: ${removed.join(", ")}` : ""].filter(Boolean);
}

/** "Talent Lead (Recruiter / HR access)", or just the built-in label. */
function describeRole(name: string | null | undefined, role: Role) {
  return !name || builtInRoleFor(name) ? ROLE_LABELS[role] : `${name} (works like ${ROLE_LABELS[role]})`;
}

export async function inviteUserAction(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await assertAdmin("users.manage");
  const name = s(form.get("name"), 120);
  const email = s(form.get("email"));
  const roleName = tidyRoleName(form.get("role"));
  const access = s(form.get("access"));
  const description = s(form.get("roleDescription"), ROLE_DESCRIPTION_MAX);
  const data = { name, email, role: roleName, access, roleDescription: description };
  const errors: Record<string, string> = {};
  if (name.length < 2) errors.name = "Enter their name.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = "Enter a valid email.";
  const nameErr = roleNameError(roleName);
  if (nameErr) errors.role = nameErr;
  else if (!findRoleChoice(roleName, await listTeamRoles()) && !isRole(access)) errors.access = `"${roleName}" is a new role. Choose which role it works like.`;
  if (Object.keys(errors).length) return { errors, data };
  const resolved = await resolveRole(roleName, access, description, me.id, form.getAll("permissions"));
  if (!resolved.ok) return { errors: resolved.errors, data };
  const r = resolved.value;
  if (r.created) await logActivity(me.id, "create", "settings", r.teamRoleId, `Added the team role ${r.name} (works like ${ROLE_LABELS[r.role]})`);
  const password = temporaryPassword();
  try {
    const id = await createAdmin({ email, name, role: r.role, password, mustChange: true, teamRoleId: r.teamRoleId });
    await logActivity(me.id, "create", "user", id, `Added ${name} (${email}) as ${describeRole(r.name, r.role)}`);
  } catch (err) {
    if (err instanceof DuplicateEmailError) return { errors: { email: err.message }, data };
    throw err;
  }
  revalidatePath("/admin/users");
  return {
    ok: true,
    persist: true,
    message: `Account created. Share these sign-in details with ${name} privately: email ${email.toLowerCase()}, temporary password ${password}. They'll choose their own password when they first sign in. This password won't be shown again.`,
  };
}

export async function updateUserAction(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await assertAdmin("users.manage");
  const id = s(form.get("id"), 40);
  const user = await getAdmin(id);
  if (!user) return { error: "This user no longer exists." };
  const name = s(form.get("name"), 120);
  const active = form.get("active") === "on";
  if (name.length < 2) return { errors: { name: "Enter their name." } };
  const resolved = await resolveRole(tidyRoleName(form.get("role")), s(form.get("access")), s(form.get("roleDescription"), ROLE_DESCRIPTION_MAX), me.id, form.getAll("permissions"));
  if (!resolved.ok) return { errors: resolved.errors };
  const { role, teamRoleId, name: roleName, created } = resolved.value;
  if (created) await logActivity(me.id, "create", "settings", teamRoleId, `Added the team role ${roleName} (works like ${ROLE_LABELS[role]})`);
  const losesSuper = user.role === "super_admin" && user.active && (role !== "super_admin" || !active);
  if (losesSuper && (await countActiveSuperAdmins(user.id)) === 0) {
    return { error: "There must always be at least one active Super Admin. Make someone else a Super Admin first." };
  }
  await updateAdmin(id, { name, role, active, teamRoleId });
  if (!active || role !== user.role) await endAllSessions(id);
  const changes = [
    user.name !== name && "name",
    (user.role !== role || user.team_role_id !== teamRoleId) && `role ${describeRole(user.role_name, user.role)} → ${describeRole(roleName, role)}`,
    user.active !== active && (active ? "reactivated" : "deactivated"),
  ].filter(Boolean);
  await logActivity(me.id, "update", "user", id, `Updated ${name}: ${changes.join(", ") || "no changes"}`);
  revalidatePath("/admin/users");
  revalidatePath(`/admin/users/${id}`);
  return { ok: true, message: id === me.id && (role !== user.role || !active) ? "Saved. You've been signed out of this account's sessions." : "Saved." };
}

export async function resetPasswordAction(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await assertAdmin("users.manage");
  const user = await getAdmin(s(form.get("id"), 40));
  if (!user) return { error: "This user no longer exists." };
  const password = temporaryPassword();
  await setPassword(user.id, password, true);
  await endAllSessions(user.id);
  await logActivity(me.id, "update", "user", user.id, `Reset the password for ${user.name}`);
  revalidatePath(`/admin/users/${user.id}`);
  return { ok: true, persist: true, message: `New temporary password for ${user.name}: ${password}. Share it privately; they'll set their own when they sign in. Any lock on the account is cleared.` };
}

/** Renames a typed-in team role or changes what it can access; everyone holding it follows. */
export async function updateTeamRoleAction(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await assertAdmin("users.manage");
  const tr = await getTeamRole(s(form.get("id"), 40));
  if (!tr) return { error: "This role no longer exists." };
  const name = tidyRoleName(form.get("name"));
  const access = s(form.get("access"));
  const description = s(form.get("description"), ROLE_DESCRIPTION_MAX);
  const nameErr = roleNameError(name);
  if (nameErr) return { errors: { name: nameErr } };
  if (builtInRoleFor(name)) return { errors: { name: `${name} is a built-in role. Choose another name.` } };
  const clash = (await listTeamRoles()).find((t) => t.id !== tr.id && t.name.toLowerCase() === name.toLowerCase());
  if (clash) return { errors: { name: `There is already a role called ${clash.name}.` } };
  if (!isRole(access)) return { errors: { access: "Choose what this role can access." } };
  if (tr.access === "super_admin" && access !== "super_admin" && tr.active_people > 0 && (await activeSuperAdminsOutside(tr.id)) === 0) {
    return { error: "There must always be at least one active Super Admin. Make someone else a Super Admin first." };
  }
  const permissions = cleanPermissions(form.getAll("permissions"));
  // Whoever manages users must keep that power, or nobody could fix it afterwards.
  if (me.permissions && tr.id === (await getAdmin(me.id))?.team_role_id && !permissions.includes("users.manage")) {
    return { error: "This is your own role. Keep \u201cAdd and change users and roles\u201d ticked, or ask another Super Admin to change it." };
  }
  const moved = await updateTeamRole(tr.id, { name, access, description, permissions });
  for (const id of moved) await endAllSessions(id);
  const changes = [
    tr.name !== name && `renamed from ${tr.name}`,
    tr.access !== access && `works like ${ROLE_LABELS[tr.access]} → ${ROLE_LABELS[access]}${moved.length ? ` for ${moved.length} ${moved.length === 1 ? "person" : "people"}` : ""}`,
    tr.description !== description && "description",
    ...permissionChanges(tr.permissions, permissions),
  ].filter(Boolean);
  await logActivity(me.id, "update", "settings", tr.id, `Updated the team role ${name}: ${changes.join(", ") || "no changes"}`);
  revalidatePath("/admin/users");
  return {
    ok: true,
    message: moved.includes(me.id) ? "Saved. Your own access changed, so you've been signed out." : moved.length ? `Saved. ${moved.length} ${moved.length === 1 ? "person was" : "people were"} signed out so the new access applies.` : "Saved.",
  };
}

export async function deleteTeamRoleAction(form: FormData) {
  const me = await assertAdmin("users.manage");
  const tr = await getTeamRole(s(form.get("id"), 40));
  if (!tr) return;
  if (await deleteTeamRole(tr.id)) await logActivity(me.id, "delete", "settings", tr.id, `Removed the team role ${tr.name}`);
  revalidatePath("/admin/users");
}
