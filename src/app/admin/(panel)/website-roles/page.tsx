import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth/session";
import { getSiteRoles, siteRolesCustomised } from "@/lib/data/site-roles";
import { defaultSiteRoles } from "@/lib/site-roles";
import { PageHeader } from "@/components/admin/ui";
import { RolesEditor } from "./RolesEditor";

export const metadata: Metadata = { title: "Website roles" };

export default async function WebsiteRolesPage() {
  await requireAdmin("settings.manage");
  const [roles, customised] = await Promise.all([getSiteRoles(), siteRolesCustomised()]);
  return (
    <>
      <PageHeader
        title="Website roles"
        description={
          <>
            The SAP areas and roles shown on the website: the homepage sphere, the SAP Expertise page, and the Careers and Upload CV forms. Add, rename, reorder or remove them here.
            {!customised && " You're looking at the built-in list; nothing has been changed yet."} Job openings are managed separately under Job Openings.
          </>
        }
      />
      <RolesEditor initial={roles} defaults={defaultSiteRoles()} />
    </>
  );
}
