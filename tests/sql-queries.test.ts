import { beforeAll, describe, expect, it, vi } from "vitest";
import { pickTestDatabase } from "./helpers/db";

/**
 * Every hand-written query in src/lib/data that the other unit tests don't
 * reach, run against real tables: PGlite by default, and a real Postgres
 * server in CI (TEST_DATABASE_URL). A typo in a column, a wrong cast or a
 * GROUP BY mistake fails here instead of on a live page.
 */

await pickTestDatabase();
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const { db } = await import("@/lib/db/client");
const users = await import("@/lib/data/users");
const openings = await import("@/lib/data/openings");
const apps = await import("@/lib/data/applications");
const candidates = await import("@/lib/data/candidates");
const clients = await import("@/lib/data/clients");
const email = await import("@/lib/data/email");
const enquiries = await import("@/lib/data/enquiries");
const mfa = await import("@/lib/data/mfa");
const talent = await import("@/lib/data/talent");
const tasks = await import("@/lib/data/tasks");
const audit = await import("@/lib/data/audit");
const interviews = await import("@/lib/data/interviews");
const jobs = await import("@/lib/data/jobs");
const { totpAt, currentStep } = await import("@/lib/auth/totp");
const alerts = await import("@/lib/data/alerts");

let adminId = "";
let openingId = "";
let candidateId = "";
let applicationId = "";

beforeAll(async () => {
  await db();
  adminId = (await users.createFirstAdmin({ email: "owner@example.test", name: "Test Owner", password: "correct-horse-42" }))!;
  const { data } = openings.parseOpening({
    title: "SAP MM Consultant", sap_module: "MM", client_name: "Query Client Test", public_client_label: "", location: "Pune",
    work_mode: "Hybrid", experience: "3–5 years", employment_type: "Permanent", salary_range: "", summary: "MM rollout.",
    description: "Configure purchasing and inventory management for an S/4HANA rollout.", skills: "SAP MM", status: "published", closing_date: "",
  });
  openingId = await openings.createOpening(data, adminId);
  const a = await apps.recordApplication({
    candidate: { email: "query.candidate@example.test", fullName: "Query Candidate", phone: "+91 90000 22222", specialisation: "SAP MM" },
    openingId, source: "job", position: "SAP MM Consultant", experience: "3–5 years",
    resume: { path: "applications/2026/12/00000000-0000-4000-8000-000000000001/resume.pdf", name: "cv.pdf", size: 1000, type: "application/pdf" },
  });
  candidateId = a.candidateId;
  applicationId = a.id;
});

describe("hand-written SQL runs against real tables", () => {
  it("users", async () => {
    expect(await users.getAdmin(adminId)).toMatchObject({ email: "owner@example.test", role: "super_admin" });
    expect(await users.getPasswordHash(adminId)).toMatch(/^scrypt|\$/);
    expect(await users.countActiveSuperAdmins()).toBe(1);
    expect(await users.countActiveSuperAdmins(adminId)).toBe(0);
    expect((await interviews.interviewerOptions()).map((u) => u.id)).toEqual([adminId]);
    expect((await tasks.taskOwnerOptions()).map((u) => u.id)).toContain(adminId);
  });

  it("openings and applications", async () => {
    expect((await openings.listOpenings({ status: "published", q: "MM" })).map((o) => o.id)).toEqual([openingId]);
    expect(await apps.clientNames()).toEqual(["Query Client Test"]);
    expect((await apps.openingOptions()).map((o) => o.id)).toContain(openingId);
    expect(await apps.getResumeRef(applicationId)).toMatchObject({ resume_path: expect.stringMatching(/^applications\//), full_name: "Query Candidate" });
    expect(await apps.talentFacets()).toBeTruthy();
    expect(await clients.clientNames()).toEqual(expect.any(Array));
  });

  it("candidates and talent", async () => {
    expect(await candidates.candidateIds({})).toContain(candidateId);
    expect(await candidates.candidateFacets()).toBeTruthy();
    expect(await talent.candidateIdByEmail("QUERY.candidate@example.test")).toBe(candidateId);
    const fileId = await talent.addCandidateFile(candidateId, { path: "candidates/2026/12/00000000-0000-4000-8000-000000000002/resume.pdf", name: "cv.pdf", size: 10, type: "pdf", text: "SAP MM", status: "ok" }, adminId);
    expect(await talent.getCandidateFileRef(fileId!)).toMatchObject({ file_path: expect.stringMatching(/^candidates\//), candidate_id: candidateId });
    expect(await talent.listPools()).toEqual([]);
    expect(await talent.resumeTextCoverage()).toBeTruthy();
    const pending = await talent.applicationsWithoutText(5);
    expect(pending.map((p) => p.id)).toContain(applicationId);
    await talent.saveApplicationText(applicationId, "ok", "SAP MM purchasing");
    expect((await talent.applicationsWithoutText(5)).map((p) => p.id)).not.toContain(applicationId);
    expect(await talent.deleteCandidateFile(fileId!, adminId)).toBeTruthy();
  });

  it("clients, requirements and notes", async () => {
    const saved = await clients.saveClient(null, { name: "Acme Query Test", industry: "", website: "", location: "", status: "prospect", account_manager_id: adminId, notes: "" }, adminId);
    const clientId = typeof saved === "object" && saved ? saved.id : "";
    expect(clientId).not.toBe("");
    const reqId = await clients.addRequirement(clientId, { title: "SAP EWM lead", sap_module: "EWM", positions: 2, needed_by: null, notes: "" }, adminId);
    expect(await clients.getRequirement(reqId as string)).toMatchObject({ title: "SAP EWM lead" });
    await clients.addClientNote(clientId, "Kick-off call booked", adminId);
    expect(await clients.deleteRequirement(reqId as string, adminId)).toBeTruthy();
    expect(await clients.getRequirement(reqId as string)).toBeNull();
  });

  it("email templates", async () => {
    const id = await email.saveTemplate(null, { name: "Query test", subject: "Hello {{first_name}}", body: "Body", active: true }, adminId);
    expect(typeof id).toBe("string");
    expect(await email.getTemplate(id as string)).toMatchObject({ name: "Query test" });
    expect(await email.saveTemplate(null, { name: "query TEST", subject: "x", body: "y", active: true }, adminId)).toBe("duplicate");
    await email.deleteTemplate(id as string);
    expect(await email.getTemplate(id as string)).toBeNull();
  });

  it("enquiries", async () => {
    await enquiries.recordEnquiry({ name: "Test Person", company: "Query Co", email: "q@example.test", phone: "1", service: "Other", requirement: "", message: "Hello there" });
    const [row] = (await enquiries.listEnquiries({ q: "Query Co" })).rows;
    await enquiries.updateEnquiry(row.id, "contacted", "Called back");
    expect(await enquiries.getEnquiry(row.id)).toMatchObject({ status: "contacted", notes: "Called back" });
    await enquiries.deleteEnquiry(row.id);
    expect(await enquiries.getEnquiry(row.id)).toBeNull();
  });

  it("two-step sign-in", async () => {
    const secret = await mfa.beginMfaSetup(adminId);
    const codes = await mfa.confirmMfaSetup(adminId, totpAt(secret, currentStep()));
    expect(codes).toHaveLength(10);
    // The same code can't be used twice; the next one can.
    expect(await mfa.checkCurrentCode(adminId, totpAt(secret, currentStep()))).toBe(false);
    expect(await mfa.checkCurrentCode(adminId, totpAt(secret, currentStep() + 1))).toBe(true);
    expect(await mfa.newRecoveryCodesFor(adminId)).toHaveLength(10);
    expect(await mfa.disableMfa(adminId)).toBe(true);
    expect(await mfa.disableMfa(adminId)).toBe(false);
  });

  it("tasks", async () => {
    const id = await tasks.createTask({ title: "Call back", notes: "", owner_id: adminId, due_on: "2026-12-01", priority: "normal", candidate_id: candidateId, application_id: null, opening_id: null, client_id: null }, adminId);
    await tasks.updateTask(id as string, { title: "Call back today", notes: "", owner_id: adminId, due_on: null, priority: "high" });
    expect((await tasks.listTasks({})).find((t) => t.id === id)).toMatchObject({ title: "Call back today", due_on: null });
    await tasks.deleteTask(id as string);
    expect((await tasks.listTasks({})).find((t) => t.id === id)).toBeUndefined();
  });

  it("audit and the job ledger", async () => {
    expect(await audit.recentFailedLogins()).toBe(0);
    expect(await jobs.claimDailyJob("maintenance", "2026-12-01")).toBe(true);
    expect(await jobs.claimDailyJob("maintenance", "2026-12-01")).toBe(false);
    expect(await Promise.all([jobs.claimDailyJob("maintenance", "2026-12-02"), jobs.claimDailyJob("maintenance", "2026-12-02")])).toEqual(expect.arrayContaining([true, false]));
    await jobs.recordJobResult("backup", { files: 3 });
    expect((await jobs.jobRuns()).backup.result).toEqual({ files: 3 });
  });

  it("deletes an opening", async () => {
    const { data } = openings.parseOpening({ title: "Temp opening", sap_module: "", client_name: "", public_client_label: "", location: "Remote", work_mode: "Remote", experience: "", employment_type: "Contract", salary_range: "", summary: "", description: "A temporary opening used only by this test case.", skills: "", status: "draft", closing_date: "" });
    const id = await openings.createOpening(data, adminId);
    await openings.deleteOpening(id);
    expect((await openings.listOpenings({})).map((o) => o.id)).not.toContain(id);
  });

  it("alerts Super Admins once a day about failed emails and an overdue backup", async () => {
    const conn = await db();
    // One team email that failed for good, and a backup that last ran two days ago.
    await conn.query(`INSERT INTO notification_outbox (kind, mail, attempts) VALUES ('careers', '{}'::jsonb, 6)`);
    await conn.query(`UPDATE job_runs SET ran_at = now() - interval '48 hours' WHERE job = 'backup'`);
    expect((await alerts.findAlerts()).alerts.map((a) => a.key)).toEqual(["outbox", "backup"]);
    expect(await alerts.raiseAlerts("https://site.example.test")).toBe(2);
    expect(await alerts.raiseAlerts("https://site.example.test")).toBe(0); // once a day
    const notes = await conn.query<{ title: string }>(`SELECT title FROM notifications WHERE user_id = $1 AND kind = 'alert' ORDER BY title`, [adminId]);
    expect(notes.map((n) => n.title)).toEqual(["1 team email could not be sent", "The off-site backup is overdue"]);
    // The same given-up email isn't raised again on another day.
    expect((await alerts.findAlerts()).alerts.map((a) => a.key)).toEqual(["backup"]);
  });
});
