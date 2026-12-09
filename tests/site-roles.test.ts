import { beforeAll, describe, expect, it, vi } from "vitest";
import { pickTestDatabase } from "./helpers/db";
import {
  defaultSiteRoles,
  parseSiteRoles,
  positionChoices,
  sapLabel,
  specialisationChoices,
  sphereLabels,
  type SiteRoles,
} from "@/lib/site-roles";
import { validateApplication } from "@/lib/forms";
import { validateCv } from "@/lib/cv";

/**
 * Website roles: the SAP areas and Careers roles are edited in the admin
 * panel and drive the homepage sphere, the SAP Expertise grid and the
 * Careers and CV forms.
 */

await pickTestDatabase();

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (jar.has(k) ? { value: jar.get(k) } : undefined),
    set: (k: string, v: string) => jar.set(k, v),
    delete: (k: string) => jar.delete(k),
  }),
  headers: async () => new Headers({ "x-forwarded-for": "192.0.2.61", "user-agent": "vitest" }),
}));
const revalidated: string[] = [];
vi.mock("next/cache", () => ({ revalidatePath: (p: string) => revalidated.push(p) }));

const { db } = await import("@/lib/db/client");
const users = await import("@/lib/data/users");
const session = await import("@/lib/auth/session");
const store = await import("@/lib/data/site-roles");
const { saveSiteRolesAction } = await import("@/app/admin/actions/site-roles");

const PASS = "roles-test-pass-42";
const clone = (r: SiteRoles): SiteRoles => JSON.parse(JSON.stringify(r));

async function signInAs(email: string) {
  jar.clear();
  expect(await session.signIn(email, PASS)).toMatchObject({ ok: true, needsCode: false });
}

function form(r: unknown) {
  const f = new FormData();
  f.set("roles", JSON.stringify(r));
  return f;
}

beforeAll(async () => {
  await db();
  await users.createAdmin({ email: "roles.owner@example.test", name: "Roles Owner", role: "super_admin", password: PASS, mustChange: false });
  await users.createAdmin({ email: "roles.recruiter@example.test", name: "Roles Recruiter", role: "recruiter", password: PASS, mustChange: false });
});

describe("the built-in lists", () => {
  it("are valid and match what the site showed before", () => {
    const d = defaultSiteRoles();
    expect(parseSiteRoles(d).errors).toEqual({});
    expect(sphereLabels(d)).toEqual(expect.arrayContaining(["S/4HANA", "FI/CO", "ABAP", "Basis"]));
    expect(sphereLabels(d)).not.toContain("Java Development");
    expect(positionChoices(d)).toEqual(expect.arrayContaining(["SAP Consulting", "Java Development", "Software Development Internship", "Other"]));
    expect(specialisationChoices(d)).toEqual(expect.arrayContaining(["SAP S/4HANA", "SAP FI/CO", "SAP Basis", "Other SAP area"]));
  });

  it("don't double the SAP prefix", () => {
    expect(sapLabel("SAP Ariba")).toBe("SAP Ariba");
    expect(sapLabel("SuccessFactors")).toBe("SAP SuccessFactors");
  });
});

describe("checking an edited list", () => {
  it("flags empty names, duplicates and empty groups by their field", () => {
    const r = clone(defaultSiteRoles());
    r.groups[0].roles.push({ code: "fi/co", name: "", sphere: true });
    r.groups[1].roles[1].code = "";
    r.groups.push({ id: "", title: "", text: "", icon: "cloud", roles: [] });
    r.positions.push({ name: "java development", sphere: false });
    const { errors } = parseSiteRoles(r);
    // The copy added to the first group comes first, so the original FI/CO is the one flagged.
    expect(errors["groups.1.roles.0.code"]).toMatch(/FI\/CO is already listed under SAP Platforms/);
    expect(errors["groups.1.roles.1.code"]).toMatch(/short name/);
    expect(errors["groups.4.title"]).toBeTruthy();
    expect(errors["groups.4.roles"]).toMatch(/at least one role/);
    expect(errors[`positions.${r.positions.length - 1}.name`]).toMatch(/twice/);
  });

  it("needs at least one and at most 40 labels on the sphere", () => {
    const none = clone(defaultSiteRoles());
    none.groups.forEach((g) => g.roles.forEach((a) => (a.sphere = false)));
    expect(parseSiteRoles(none).errors.form).toMatch(/at least one/);

    const many = clone(defaultSiteRoles());
    many.positions = Array.from({ length: 30 }, (_, i) => ({ name: `Role number ${i + 1}`, sphere: true }));
    expect(parseSiteRoles(many).errors.form).toMatch(/Up to 40/);
  });

  it("tidies spacing and gives new groups a unique id", () => {
    const r = clone(defaultSiteRoles());
    r.groups.push({ id: "", title: "  SAP   Cloud  Suite ", text: "", icon: "cloud", roles: [{ code: " Ariba ", name: "Procurement", sphere: true }] });
    r.groups.push({ id: "", title: "SAP Cloud Suite", text: "", icon: "cloud", roles: [{ code: "Concur", name: "", sphere: false }] });
    const { data, errors } = parseSiteRoles(r);
    expect(errors).toEqual({});
    expect(data.groups[4]).toMatchObject({ id: "sap-cloud-suite", title: "SAP Cloud Suite", roles: [{ code: "Ariba" }] });
    expect(data.groups[5].id).toBe("sap-cloud-suite-2");
  });
});

describe("the forms follow the list", () => {
  it("accept a newly added role and refuse one that isn't listed", () => {
    const r = clone(defaultSiteRoles());
    r.positions.push({ name: "SAP Basis Administrator", sphere: true });
    r.groups[0].roles.push({ code: "Ariba", name: "Procurement", sphere: true });
    const file = { size: 1000, type: "application/pdf", name: "cv.pdf" };
    const app = { fullName: "Test Person", email: "t@example.test", phone: "+91 90000 00000", experience: "3–5 years", consent: "yes" };

    expect(validateApplication({ ...app, position: "SAP Basis Administrator" }, file, { positions: positionChoices(r) }).errors).toEqual({});
    expect(validateApplication({ ...app, position: "SAP Basis Administrator" }, file).errors.position).toBeTruthy();

    const cv = {
      fullName: "Test Person",
      email: "t@example.test",
      phone: "+91 90000 00000",
      location: "Pune",
      preferredLocation: "Pune",
      specialisation: "SAP Ariba",
      experience: "5–8 years",
      employmentType: "Contract",
      consent: "yes",
    };
    expect(validateCv(cv, file, { specialisations: specialisationChoices(r) }).errors.specialisation).toBeUndefined();
    expect(validateCv(cv, file).errors.specialisation).toBeTruthy();
  });
});

describe("saving from the admin panel", () => {
  it("uses the built-in list until something is saved", async () => {
    expect(await store.siteRolesCustomised()).toBe(false);
    expect(await store.getSiteRoles()).toEqual(defaultSiteRoles());
  });

  it("is refused for recruiters", async () => {
    await signInAs("roles.recruiter@example.test");
    await expect(saveSiteRolesAction({}, form(defaultSiteRoles()))).rejects.toThrow();
    expect(await store.siteRolesCustomised()).toBe(false);
  });

  it("returns field errors and saves nothing when the list has problems", async () => {
    await signInAs("roles.owner@example.test");
    const r = clone(defaultSiteRoles());
    r.groups[0].roles[0].code = "";
    const res = await saveSiteRolesAction({}, form(r));
    expect(res.errors?.["groups.0.roles.0.code"]).toBeTruthy();
    expect(await store.siteRolesCustomised()).toBe(false);
  });

  it("saves a new role, refreshes the public pages and logs the change", async () => {
    await signInAs("roles.owner@example.test");
    const r = clone(defaultSiteRoles());
    r.groups.push({ id: "", title: "SAP Cloud Suite", text: "Line-of-business cloud products.", icon: "cloud", roles: [{ code: "SuccessFactors", name: "HR in the cloud", sphere: true }] });
    r.positions.push({ name: "SAP Basis Administrator", sphere: true });
    revalidated.length = 0;
    expect(await saveSiteRolesAction({}, form(r))).toMatchObject({ ok: true });

    const saved = await store.getSiteRoles();
    expect(sphereLabels(saved)).toEqual(expect.arrayContaining(["SuccessFactors", "SAP Basis Administrator"]));
    expect(specialisationChoices(saved)).toContain("SAP SuccessFactors");
    expect(positionChoices(saved)).toContain("SAP Basis Administrator");
    expect(revalidated).toEqual(expect.arrayContaining(["/", "/sap-expertise", "/careers", "/upload-cv"]));

    const conn = await db();
    const [log] = await conn.query<{ summary: string }>(`SELECT summary FROM activity_log WHERE entity = 'settings' ORDER BY created_at DESC LIMIT 1`);
    expect(log.summary).toMatch(/added SuccessFactors, SAP Basis Administrator/);
  });

  it("falls back to the built-in list if the stored one is damaged", async () => {
    const conn = await db();
    await conn.query(`UPDATE settings SET value = '{"groups": "nope"}'::jsonb WHERE key = 'roles'`);
    expect(await store.getSiteRoles()).toEqual(defaultSiteRoles());
  });
});
