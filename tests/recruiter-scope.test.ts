import { beforeAll, describe, expect, it, vi } from "vitest";
import { pickTestDatabase } from "./helpers/db";

/**
 * Audit M-13: with "Recruiters see only their own candidates and applications"
 * on, a recruiter sees what is assigned to them, what is on their openings and
 * what nobody has claimed yet; everything else is hidden from lists, search,
 * detail pages, downloads and bulk actions. Off (the default), nothing changes.
 */

await pickTestDatabase();
delete process.env.MAIL_TRANSPORT;

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (jar.has(k) ? { value: jar.get(k) } : undefined),
    set: (k: string, v: string) => jar.set(k, v),
    delete: (k: string) => jar.delete(k),
  }),
  headers: async () => new Headers({ "x-forwarded-for": "192.0.2.44", "user-agent": "vitest" }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const { db } = await import("@/lib/db/client");
const users = await import("@/lib/data/users");
const session = await import("@/lib/auth/session");
const settings = await import("@/lib/data/settings");
const apps = await import("@/lib/data/applications");
const candidates = await import("@/lib/data/candidates");
const openings = await import("@/lib/data/openings");
const bulk = await import("@/lib/data/bulk");
const interviews = await import("@/lib/data/interviews");
const dashboard = await import("@/lib/data/dashboard");

const PASS = "scope-test-pass-42";
let adminId = "";
let annaId = "";
let benId = "";
let annaOpening = "";
const ids: Record<string, { id: string; candidateId: string }> = {};

async function signInAs(email: string) {
  jar.clear();
  const r = await session.signIn(email, PASS);
  expect(r).toMatchObject({ ok: true, needsCode: false });
}

async function setOwnOnly(on: boolean) {
  await settings.saveSettings({ ...(await settings.getSettings()), recruitersOwnRecordsOnly: on });
}

const app = (key: string, email: string, extra: Partial<Parameters<typeof apps.recordApplication>[0]> = {}) =>
  apps
    .recordApplication({
      candidate: { email, fullName: `Scope ${key}`, phone: "+91 90000 44000" },
      source: "careers",
      position: "SAP FICO",
      experience: "3–5 years",
      resume: { path: `applications/2026/12/${crypto.randomUUID()}/resume.pdf`, name: "cv.pdf", size: 1000, type: "application/pdf" },
      ...extra,
    })
    .then((r) => (ids[key] = { id: r.id, candidateId: r.candidateId }));

beforeAll(async () => {
  await db();
  adminId = await users.createAdmin({ email: "scope.admin@example.test", name: "Scope Admin", role: "super_admin", password: PASS, mustChange: false });
  annaId = await users.createAdmin({ email: "scope.anna@example.test", name: "Scope Anna", role: "recruiter", password: PASS, mustChange: false });
  benId = await users.createAdmin({ email: "scope.ben@example.test", name: "Scope Ben", role: "recruiter", password: PASS, mustChange: false });

  const parsed = openings.parseOpening({
    title: "SAP MM Consultant (scope)",
    sap_module: "MM",
    client_name: "Scope Client",
    public_client_label: "A manufacturing company",
    location: "Pune",
    work_mode: "Hybrid",
    experience: "3–5 years",
    employment_type: "Permanent",
    salary_range: "",
    summary: "MM rollout.",
    description: "Lead the MM workstream of an S/4HANA rollout across three plants.",
    skills: "SAP MM",
    status: "published",
    closing_date: "",
  });
  annaOpening = await openings.createOpening(parsed.data, adminId);
  await openings.setOpeningRecruiters(annaOpening, [annaId]);

  await app("assignedToAnna", "scope.one@example.test");
  await apps.assignApplication(ids.assignedToAnna.id, annaId, adminId);
  await app("onAnnasOpening", "scope.two@example.test", { openingId: annaOpening, source: "job", position: "SAP MM Consultant (scope)" });
  await app("assignedToBen", "scope.three@example.test");
  await apps.assignApplication(ids.assignedToBen.id, benId, adminId);
  await app("unclaimed", "scope.four@example.test");
});

describe("M-13: recruiters limited to their own records", () => {
  it("changes nothing while the setting is off", async () => {
    await setOwnOnly(false);
    await signInAs("scope.anna@example.test");
    expect(await apps.getApplication(ids.assignedToBen.id)).not.toBeNull();
    expect(await candidates.getCandidate(ids.assignedToBen.candidateId)).not.toBeNull();
  });

  it("hides another recruiter's application and candidate everywhere when on", async () => {
    await setOwnOnly(true);
    await signInAs("scope.anna@example.test");

    const listed = (await apps.listApplications({ q: "Scope" })).rows.map((r) => r.id);
    expect(listed).toEqual(expect.arrayContaining([ids.assignedToAnna.id, ids.onAnnasOpening.id, ids.unclaimed.id]));
    expect(listed).not.toContain(ids.assignedToBen.id);

    // Detail page, resume download, candidate profile, its export and search.
    expect(await apps.getApplication(ids.assignedToBen.id)).toBeNull();
    expect(await apps.getResumeRef(ids.assignedToBen.id)).toBeNull();
    expect(await candidates.getCandidate(ids.assignedToBen.candidateId)).toBeNull();
    expect(await candidates.exportCandidateData(ids.assignedToBen.candidateId)).toBeNull();
    const found = (await candidates.listCandidates({ q: "Scope" })).rows.map((r) => r.id);
    expect(found).not.toContain(ids.assignedToBen.candidateId);
    expect(found).toContain(ids.assignedToAnna.candidateId);

    // Pipeline, CSV export, bulk actions and the ZIP download.
    expect((await apps.listPipeline({})).cards.map((c) => c.id)).not.toContain(ids.assignedToBen.id);
    expect((await apps.exportApplications({})).map((r) => r.id)).not.toContain(ids.assignedToBen.id);
    expect(await bulk.bulkSetStatus([ids.assignedToBen.id], "screening", annaId)).toBe(0);
    expect((await bulk.resumeRefs([ids.assignedToBen.id, ids.assignedToAnna.id])).map((r) => r.id)).toEqual([ids.assignedToAnna.id]);

    // Writes to a hidden candidate do nothing.
    expect(await candidates.setCandidateFields(ids.assignedToBen.candidateId, { priority: "urgent" }, annaId)).toBe(false);

    // The dashboard's recent list.
    expect((await dashboard.dashboardStats()).recent.map((r) => r.id)).not.toContain(ids.assignedToBen.id);
  });

  it("still shows interviews the recruiter sits on, and nothing else of the other recruiter's", async () => {
    await setOwnOnly(true);
    await signInAs("scope.admin@example.test");
    const at = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const base = { round: "Technical round 1", scheduledAt: at, durationMinutes: 60, mode: "video" as const, location: "https://meet.example.test/x", notes: "" };
    const onPanel = await interviews.scheduleInterview(ids.assignedToBen.id, { ...base, panel: [annaId] }, adminId);
    const notOnPanel = await interviews.scheduleInterview(ids.assignedToBen.id, { ...base, scheduledAt: new Date(Date.now() + 4 * 86_400_000).toISOString(), panel: [benId] }, adminId);
    await signInAs("scope.anna@example.test");
    expect(await interviews.getInterview(String(onPanel))).not.toBeNull();
    expect(await interviews.getInterview(String(notOnPanel))).toBeNull();
  });

  it("never limits Super Admins or the other recruiter's own view", async () => {
    await setOwnOnly(true);
    await signInAs("scope.admin@example.test");
    expect(await apps.getApplication(ids.assignedToBen.id)).not.toBeNull();
    await signInAs("scope.ben@example.test");
    expect(await apps.getApplication(ids.assignedToBen.id)).not.toBeNull();
    expect(await apps.getApplication(ids.assignedToAnna.id)).toBeNull();
    expect(await apps.getApplication(ids.unclaimed.id)).not.toBeNull();
    await setOwnOnly(false);
  });
});
