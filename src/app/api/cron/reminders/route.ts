import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { claimReminder, interviewIcs, interviewsNeedingReminder, releaseReminder } from "@/lib/data/interviews";
import { INTERVIEW_MODE_LABELS } from "@/lib/data/constants";
import { escapeHtml, isMailConfigured, sendMail, tableHtml } from "@/lib/mailer";
import { claimDueReminders } from "@/lib/data/tasks";
import { notify } from "@/lib/data/notifications";
import { pruneAudit } from "@/lib/data/audit";
import { getSettings } from "@/lib/data/settings";
import { sweepOrphanFiles } from "@/lib/data/files";
import { retryOutbox } from "@/lib/data/outbox";
import { claimDailyJob, istHour, recordJobResult } from "@/lib/data/jobs";
import { raiseAlerts } from "@/lib/data/alerts";
import { errorMessage, log } from "@/lib/log";

export const dynamic = "force-dynamic";

const digest = (s: string) => createHash("sha256").update(s).digest();

/** Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. Without a secret the route stays closed. */
function authorised(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const given = req.headers.get("authorization") ?? "";
  return timingSafeEqual(digest(given), digest(`Bearer ${secret}`));
}

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) + " IST";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** In-app nudges for tasks that are due or overdue and candidate follow-ups that have come due. */
async function inAppReminders() {
  const { tasks, followUps } = await claimDueReminders();
  let notified = 0;
  for (const t of tasks) {
    const parts = [t.overdue ? `${plural(t.overdue, "overdue task")}` : "", t.due_today ? `${plural(t.due_today, "task")} due today` : ""].filter(Boolean);
    notified += await notify([t.owner_id], null, "task", `You have ${parts.join(" and ")}`, "/admin/tasks");
  }
  for (const f of followUps) {
    notified += await notify([f.owner_id], null, "followup", `${plural(f.count, "candidate follow-up")} due`, "/admin/candidates?followUp=due");
  }
  return notified;
}

/**
 * In-app task and follow-up reminders go out from 08:00 IST, once a day.
 * REMINDER_HOUR_IST changes the hour (0 sends them on the day's first run).
 */
const morningHour = () => {
  const h = Number(process.env.REMINDER_HOUR_IST);
  return Number.isInteger(h) && h >= 0 && h <= 23 && process.env.REMINDER_HOUR_IST !== "" ? h : 8;
};

/**
 * Runs every hour (vercel.json). Each run:
 * - retries team emails that failed to send (hourly, so a fixed SMTP server catches up quickly);
 * - emails each interview panel once, about 24 hours before the interview.
 * From 08:00 IST it also posts the day's in-app reminders for due tasks and follow-ups
 * (each task once a day) and, once a day, alerts Super Admins to failed team emails or an
 * overdue backup (lib/data/alerts.ts). Once a day it deletes audit entries past the retention period and
 * stored files nothing points to. Every step claims its work first, so the route is safe to
 * run as often as you like, and by hand.
 */
export async function GET(req: Request) {
  if (!authorised(req)) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  let notified = 0;
  let alerts = 0;
  if (istHour() >= morningHour()) {
    try {
      notified = await inAppReminders();
    } catch (err) {
      log("error", "cron.reminders_failed", { error: errorMessage(err) });
    }
    try {
      alerts = await raiseAlerts(process.env.ADMIN_ORIGIN?.replace(/\/$/, "") || new URL(req.url).origin);
    } catch (err) {
      log("error", "cron.alerts_failed", { error: errorMessage(err) });
    }
  }
  let pruned: Awaited<ReturnType<typeof pruneAudit>> | null = null;
  let files: Awaited<ReturnType<typeof sweepOrphanFiles>> | null = null;
  let daily = false;
  try {
    daily = await claimDailyJob("maintenance");
  } catch (err) {
    log("error", "cron.claim_failed", { error: errorMessage(err) });
  }
  if (daily) {
    try {
      pruned = await pruneAudit((await getSettings()).auditRetentionDays);
    } catch (err) {
      log("error", "cron.audit_cleanup_failed", { error: errorMessage(err) });
    }
    try {
      files = await sweepOrphanFiles();
    } catch (err) {
      log("error", "cron.file_cleanup_failed", { error: errorMessage(err) });
    }
  }
  if (!isMailConfigured()) {
    const body = { sent: 0, notified, alerts, daily, pruned, files, skipped: "Email is not configured" };
    await recordJobResult("cron", { notified, daily, mail: false }).catch(() => {});
    return NextResponse.json(body);
  }
  let outbox: Awaited<ReturnType<typeof retryOutbox>> | null = null;
  try {
    outbox = await retryOutbox();
  } catch (err) {
    log("error", "cron.outbox_failed", { error: errorMessage(err) });
  }

  const origin = process.env.ADMIN_ORIGIN?.replace(/\/$/, "") || new URL(req.url).origin;
  const due = await interviewsNeedingReminder(24);
  let sent = 0;
  const failed: string[] = [];
  for (const i of due) {
    const to = i.panel.map((p) => p.email).filter(Boolean);
    if (!to.length || !(await claimReminder(i.id))) continue;
    const role = i.opening_title ?? i.position;
    try {
      await sendMail({
        to: to.join(", "),
        subject: `Reminder: ${i.round} with ${i.candidate_name}, ${when(i.scheduled_at)}`,
        text: [
          `${i.round} with ${i.candidate_name} for ${role}`,
          `When: ${when(i.scheduled_at)} (${i.duration_minutes} minutes)`,
          `How: ${INTERVIEW_MODE_LABELS[i.mode]}${i.location ? ` – ${i.location}` : ""}`,
          `Panel: ${i.panel.map((p) => p.name).join(", ")}`,
          `Details and feedback: ${origin}/admin/interviews/${i.id}`,
        ].join("\n"),
        html:
          tableHtml(`Reminder: ${i.round} with ${i.candidate_name}`, [
            ["Role", role],
            ["When", `${when(i.scheduled_at)} (${i.duration_minutes} minutes)`],
            ["How", `${INTERVIEW_MODE_LABELS[i.mode]}${i.location ? ` – ${i.location}` : ""}`],
            ["Panel", i.panel.map((p) => p.name).join(", ")],
          ]) + `<p style="font-family:Arial,sans-serif"><a href="${escapeHtml(`${origin}/admin/interviews/${i.id}`)}">Open the interview and leave feedback</a></p>`,
        attachments: [{ filename: "interview.ics", content: Buffer.from(interviewIcs(i, origin)), contentType: "text/calendar" }],
      });
      sent++;
    } catch (err) {
      log("error", "cron.reminder_failed", { interview: i.id, error: errorMessage(err) });
      await releaseReminder(i.id);
      failed.push(i.id);
    }
  }
  log("info", "cron.done", { due: due.length, sent, failed: failed.length, notified, daily, outbox });
  await recordJobResult("cron", { due: due.length, sent, failed: failed.length, notified, daily, mail: true }).catch(() => {});
  return NextResponse.json({ due: due.length, sent, failed: failed.length, notified, alerts, daily, pruned, files, outbox });
}
