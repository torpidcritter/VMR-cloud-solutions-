import "server-only";
import { db } from "@/lib/db/client";
import { escapeHtml, isMailConfigured, sendMail } from "@/lib/mailer";
import { notify } from "./notifications";
import { outboxStats } from "./outbox";
import { claimDailyJob, jobRuns, recordJobResult } from "./jobs";
import { errorMessage, log } from "@/lib/log";

/**
 * Problems nobody would otherwise notice, raised by the hourly job once a
 * day (from the morning reminder hour) to every active Super Admin, in the
 * panel and by email when email works:
 * - team emails about new submissions that failed for good since the last alert;
 * - the off-site backup is overdue (more than 36 hours since it last ran),
 *   or its last run stopped because the resume store looked empty.
 * The uptime check for the site itself is .github/workflows/uptime.yml.
 */

export type Alert = { key: string; title: string; detail: string; link: string };

export async function findAlerts(now = Date.now()): Promise<{ alerts: Alert[]; gaveUp: number }> {
  const alerts: Alert[] = [];
  const runs = await jobRuns();
  const { gaveUp } = await outboxStats();
  const alerted = Number((runs.alerts?.result as { gaveUp?: number } | undefined)?.gaveUp ?? 0);
  if (gaveUp > alerted) {
    const n = gaveUp - alerted;
    alerts.push({
      key: "outbox",
      title: `${n} team email${n === 1 ? "" : "s"} could not be sent`,
      detail: "Emails about new applications or CVs failed after several tries. The submissions are saved under Applications; check the SMTP settings in Vercel.",
      link: "/admin/settings",
    });
  }
  const backup = runs.backup;
  if (backup) {
    const hours = (now - new Date(backup.ran_at).getTime()) / 3_600_000;
    const skipped = (backup.result as { files?: { skipped?: string | null } }).files?.skipped;
    if (hours > 36) {
      alerts.push({
        key: "backup",
        title: "The off-site backup is overdue",
        detail: `It last ran ${Math.round(hours)} hours ago. Check GitHub → Actions → Off-site backup.`,
        link: "/admin/settings",
      });
    } else if (skipped) {
      alerts.push({ key: "backup", title: "The off-site backup stopped to be safe", detail: skipped, link: "/admin/settings" });
    }
  }
  return { alerts, gaveUp };
}

/** Raises today's alerts once. Returns how many alerts went out. */
export async function raiseAlerts(origin: string) {
  if (!(await claimDailyJob("alerts-check"))) return 0;
  const { alerts, gaveUp } = await findAlerts();
  await recordJobResult("alerts", { gaveUp, raised: alerts.map((a) => a.key) });
  if (!alerts.length) return 0;
  const conn = await db();
  const admins = await conn.query<{ id: string; email: string }>(`SELECT id, email FROM admin_users WHERE active AND role = 'super_admin'`);
  for (const a of alerts)
    await notify(
      admins.map((u) => u.id),
      null,
      "alert",
      a.title,
      a.link,
    );
  if (isMailConfigured() && admins.length) {
    try {
      await sendMail({
        to: admins.map((u) => u.email).join(", "),
        subject: alerts.length === 1 ? `VMR admin: ${alerts[0].title}` : `VMR admin: ${alerts.length} things need attention`,
        text: alerts.map((a) => `${a.title}\n${a.detail}\n${origin}${a.link}`).join("\n\n"),
        html: alerts
          .map(
            (a) =>
              `<p style="font-family:Arial,sans-serif"><strong>${escapeHtml(a.title)}</strong><br>${escapeHtml(a.detail)}<br><a href="${escapeHtml(origin + a.link)}">Open the admin panel</a></p>`,
          )
          .join(""),
      });
    } catch (err) {
      log("error", "alerts.email_failed", { error: errorMessage(err) });
    }
  }
  log("warn", "alerts.raised", { alerts: alerts.map((a) => a.key) });
  return alerts.length;
}
