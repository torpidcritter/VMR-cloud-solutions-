"use server";

import { revalidatePath } from "next/cache";
import { assertAdmin } from "@/lib/auth/session";
import { getSiteRoles, saveSiteRoles } from "@/lib/data/site-roles";
import { logActivity } from "@/lib/data/activity";
import { parseSiteRoles, sphereLabels, totalSapRoles, type SiteRoles } from "@/lib/site-roles";
import type { ActionState } from "@/components/admin/forms";

/** Pages that show the role lists; refreshed straight away after a save. */
function refreshSite() {
  for (const p of ["/", "/services", "/sap-expertise", "/careers", "/upload-cv"]) revalidatePath(p);
  revalidatePath("/admin/website-roles");
}

function describeChange(before: SiteRoles, after: SiteRoles) {
  const sapBefore = new Set(before.groups.flatMap((g) => g.roles.map((r) => r.code)));
  const sapAfter = new Set(after.groups.flatMap((g) => g.roles.map((r) => r.code)));
  const posBefore = new Set(before.positions.map((p) => p.name));
  const posAfter = new Set(after.positions.map((p) => p.name));
  const added = [...[...sapAfter].filter((c) => !sapBefore.has(c)), ...[...posAfter].filter((n) => !posBefore.has(n))];
  const removed = [...[...sapBefore].filter((c) => !sapAfter.has(c)), ...[...posBefore].filter((n) => !posAfter.has(n))];
  const parts = [
    added.length ? `added ${added.join(", ")}` : "",
    removed.length ? `removed ${removed.join(", ")}` : "",
    `${totalSapRoles(after)} SAP areas, ${after.positions.length} application roles, ${sphereLabels(after).length} on the sphere`,
  ].filter(Boolean);
  return `Updated website roles: ${parts.join("; ")}`;
}

export async function saveSiteRolesAction(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await assertAdmin("settings.manage");
  let raw: unknown;
  try {
    raw = JSON.parse(String(form.get("roles") ?? ""));
  } catch {
    return { error: "The list couldn't be read. Reload the page and try again." };
  }
  const { data, errors } = parseSiteRoles(raw);
  if (Object.keys(errors).length) return { error: "Some roles need attention. They're marked below.", errors };
  const before = await getSiteRoles();
  await saveSiteRoles(data);
  await logActivity(me.id, "update", "settings", null, describeChange(before, data).slice(0, 1000));
  refreshSite();
  return { ok: true, message: "Roles saved. The website shows them now." };
}

