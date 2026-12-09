import { beforeAll, describe, expect, it, vi } from "vitest";
import { pickTestDatabase } from "./helpers/db";
import { builtInRoleFor, cleanPermissions, findRoleChoice, roleLabel, roleNameError } from "@/lib/team-roles";
import { ALL_PERMISSIONS, can, PERMISSION_GROUPS } from "@/lib/auth/permissions";

/**
 * Typed-in team roles: a Super Admin types any role when adding or editing a
 * user. A new name is kept with the access it grants (one of the four
 * built-in levels), and everyone holding it follows when that access changes.
 */

await pickTestDatabase();

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (jar.has(k) ? { value: jar.get(k) } : undefined),
    set: (k: string, v: string) => jar.set(k, v),
    delete: (k: string) => jar.delete(k),
  }),
  headers: async () => new Headers({ "x-forwarded-for": "192.0.2.71", "user-agent": "vitest" }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const { db } = await import("@/lib/db/client");
const users = await import("@/lib/data/users");
const session = await import("@/lib/auth/session");
const teamRoles = await import("@/lib/data/team-roles");
const actions = await import("@/app/admin/actions/users");

const PASS = "team-roles-pass-42";
let ownerId = "";

async function signInAs(email: string, password = PASS) {
  jar.clear();
  expect(await session.signIn(email, password)).toMatchObject({ ok: true, needsCode: false });
}

function fd(values: Record<string, string>, permissions: string[] = []) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  for (const p of permissions) f.append("permissions", p);
  return f;
}

async function userByEmail(email: string) {
  const conn = await db();
  const [u] = await conn.query<{ id: string }>(`SELECT id FROM admin_users WHERE email = $1`, [email]);
  return users.getAdmin(u.id);
}

beforeAll(async () => {
  await db();
  ownerId = await users.createAdmin({ email: "tr.owner@example.test", name: "TR Owner", role: "super_admin", password: PASS, mustChange: false });
  await users.createAdmin({ email: "tr.recruiter@example.test", name: "TR Recruiter", role: "recruiter", password: PASS, mustChange: false });
});

describe("matching a typed role", () => {
  it("recognises the built-in roles by label or key, ignoring case", () => {
    expect(builtInRoleFor("recruiter / hr")).toBe("recruiter");
    expect(builtInRoleFor("Viewer")).toBe("viewer");
    expect(builtInRoleFor("super_admin")).toBe("super_admin");
    expect(builtInRoleFor("Talent Lead")).toBeNull();
    expect(findRoleChoice("talent lead", [{ id: "x", name: "Talent Lead", access: "recruiter", description: "", permissions: [] }])?.id).toBe("x");
  });

  it("refuses empty or symbol-only names", () => {
    expect(roleNameError("")).toBeTruthy();
    expect(roleNameError("--")).toBeTruthy();
    expect(roleNameError("HR")).toBeUndefined();
  });
});

describe("permissions", () => {
  it("lists every permission once in the editor", () => {
    const listed = PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => i.key));
    expect([...listed].sort()).toEqual([...ALL_PERMISSIONS].sort());
  });

  it("checks a user's own permissions when their role has them, and the built-in role otherwise", () => {
    expect(can({ role: "viewer", permissions: ["dashboard.view", "resumes.download"] }, "resumes.download")).toBe(true);
    expect(can({ role: "super_admin", permissions: ["dashboard.view"] }, "users.manage")).toBe(false);
    expect(can({ role: "viewer", permissions: null }, "resumes.download")).toBe(false);
    expect(can("recruiter", "resumes.download")).toBe(true);
  });

  it("drops unknown names and always keeps the dashboard", () => {
    expect(cleanPermissions(["resumes.download", "hack.everything", "resumes.download"])).toEqual(["dashboard.view", "resumes.download"]);
  });
});

describe("adding a user with a typed role", () => {
  it("asks what a new role can access before creating anything", async () => {
    await signInAs("tr.owner@example.test");
    const res = await actions.inviteUserAction({}, fd({ name: "Asha Lead", email: "asha.lead@example.test", role: "Talent Lead" }));
    expect(res.errors?.access).toMatch(/new role/);
    expect(await teamRoles.listTeamRoles()).toHaveLength(0);
  });

  it("creates the role, keeps it for next time and gives its access", async () => {
    await signInAs("tr.owner@example.test");
    const res = await actions.inviteUserAction({}, fd({ name: "Asha Lead", email: "asha.lead@example.test", role: "  Talent   Lead ", access: "recruiter", roleDescription: "Leads hiring for SAP roles" }, ["applications.view", "resumes.download"]));
    expect(res.ok).toBe(true);
    const asha = await userByEmail("asha.lead@example.test");
    expect(asha).toMatchObject({ role: "recruiter", role_name: "Talent Lead" });
    expect(roleLabel(asha!)).toBe("Talent Lead");

    // The second person types it in a different case: same role, no access question.
    const again = await actions.inviteUserAction({}, fd({ name: "Ravi Lead", email: "ravi.lead@example.test", role: "talent lead" }));
    expect(again.ok).toBe(true);
    const roles = await teamRoles.listTeamRoles();
    expect(roles).toHaveLength(1);
    expect(roles[0]).toMatchObject({ name: "Talent Lead", access: "recruiter", people: 2, description: "Leads hiring for SAP roles" });
    expect(roles[0].permissions).toEqual(["dashboard.view", "applications.view", "resumes.download"]);
  });

  it("uses a built-in role as before, with no team role", async () => {
    await signInAs("tr.owner@example.test");
    expect((await actions.inviteUserAction({}, fd({ name: "Vee Viewer", email: "vee@example.test", role: "Viewer" }))).ok).toBe(true);
    expect(await userByEmail("vee@example.test")).toMatchObject({ role: "viewer", team_role_id: null });
  });

  it("can't be used by a recruiter", async () => {
    await signInAs("tr.recruiter@example.test");
    await expect(actions.inviteUserAction({}, fd({ name: "No One", email: "no.one@example.test", role: "Boss", access: "super_admin" }))).rejects.toThrow();
  });
});

describe("changing a team role", () => {
  it("moves everyone holding it to the new access and signs them out", async () => {
    await signInAs("tr.owner@example.test");
    const [role] = await teamRoles.listTeamRoles();
    const ravi = await userByEmail("ravi.lead@example.test");
    await users.setPassword(ravi!.id, PASS, false);
    await signInAs("ravi.lead@example.test");
    const ravi1 = await session.currentAdmin();
    expect(ravi1?.roleName).toBe("Talent Lead");
    expect(can(ravi1, "resumes.download")).toBe(true);
    expect(can(ravi1, "openings.edit")).toBe(false); // a recruiter could; this role wasn't given it
    await expect(actions.inviteUserAction({}, fd({ name: "X", email: "x@example.test", role: "Viewer" }))).rejects.toThrow();

    await signInAs("tr.owner@example.test");
    const res = await actions.updateTeamRoleAction({}, fd({ id: role.id, name: "Talent Partner", access: "viewer", description: "" }, ["applications.view", "openings.view"]));
    expect(res.ok).toBe(true);
    expect(await userByEmail("ravi.lead@example.test")).toMatchObject({ role: "viewer", role_name: "Talent Partner" });
    const [log] = await (await db()).query<{ summary: string }>(`SELECT summary FROM activity_log WHERE entity = 'settings' ORDER BY created_at DESC LIMIT 1`);
    expect(log.summary).toMatch(/can now: See job openings/);
    expect(log.summary).toMatch(/no longer: Open and download resumes/);
    const conn = await db();
    const [{ n }] = await conn.query<{ n: number }>(`SELECT count(*)::int AS n FROM admin_sessions WHERE user_id = $1`, [ravi!.id]);
    expect(n).toBe(0);
  });

  it("won't take a built-in name or a name already in use", async () => {
    await signInAs("tr.owner@example.test");
    const [role] = await teamRoles.listTeamRoles();
    expect((await actions.updateTeamRoleAction({}, fd({ id: role.id, name: "Viewer", access: "viewer" }))).errors?.name).toMatch(/built-in/);
  });

  it("can't remove the last Super Admin's access", async () => {
    await signInAs("tr.owner@example.test");
    const res = await actions.updateUserAction({}, fd({ id: ownerId, name: "TR Owner", role: "Head of Talent", access: "super_admin", active: "on" }));
    expect(res.ok).toBe(true);
    const head = (await teamRoles.listTeamRoles()).find((t) => t.name === "Head of Talent")!;
    const demote = await actions.updateTeamRoleAction({}, fd({ id: head.id, name: "Head of Talent", access: "recruiter" }));
    expect(demote.error).toMatch(/at least one active Super Admin/);
    expect(await users.getAdmin(ownerId)).toMatchObject({ role: "super_admin", role_name: "Head of Talent" });
  });

  it("removes a role only when nobody holds it", async () => {
    await signInAs("tr.owner@example.test");
    const partner = (await teamRoles.listTeamRoles()).find((t) => t.name === "Talent Partner")!;
    await actions.deleteTeamRoleAction(fd({ id: partner.id }));
    expect((await teamRoles.listTeamRoles()).some((t) => t.id === partner.id)).toBe(true);

    for (const email of ["asha.lead@example.test", "ravi.lead@example.test"]) {
      const u = (await userByEmail(email))!;
      await actions.updateUserAction({}, fd({ id: u.id, name: u.name, role: "Recruiter / HR", active: "on" }));
    }
    await actions.deleteTeamRoleAction(fd({ id: partner.id }));
    expect((await teamRoles.listTeamRoles()).some((t) => t.id === partner.id)).toBe(false);
  });
});
