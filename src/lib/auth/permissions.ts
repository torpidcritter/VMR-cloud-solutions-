/**
 * Admin roles and what each may do. Checked on the server for every page,
 * action and download; the UI only hides what the server would refuse.
 */

export const ROLES = ["super_admin", "recruiter", "sales", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  super_admin: "Super Admin",
  recruiter: "Recruiter / HR",
  sales: "Sales (SAP Practice)",
  viewer: "Viewer",
};

export type Permission =
  | "dashboard.view"
  | "openings.view"
  | "openings.edit"
  | "openings.delete"
  | "openings.viewClient"
  | "candidates.edit"
  | "candidates.contact"
  | "candidates.export"
  | "candidates.merge"
  | "interviews.manage"
  | "talent.manage"
  | "clients.view"
  | "clients.edit"
  | "clients.delete"
  | "email.send"
  | "tasks.manage"
  | "analytics.view"
  | "applications.view"
  | "applications.update"
  | "applications.delete"
  | "applications.export"
  | "resumes.download"
  | "enquiries.view"
  | "enquiries.update"
  | "users.manage"
  | "settings.manage"
  | "activity.view";

const ALL: Permission[] = [
  "dashboard.view",
  "openings.view",
  "openings.edit",
  "openings.delete",
  "openings.viewClient",
  "candidates.edit",
  "candidates.contact",
  "candidates.export",
  "candidates.merge",
  "interviews.manage",
  "talent.manage",
  "clients.view",
  "clients.edit",
  "clients.delete",
  "email.send",
  "tasks.manage",
  "analytics.view",
  "applications.view",
  "applications.update",
  "applications.delete",
  "applications.export",
  "resumes.download",
  "enquiries.view",
  "enquiries.update",
  "users.manage",
  "settings.manage",
  "activity.view",
];

const GRANTS: Record<Role, Permission[]> = {
  super_admin: ALL,
  recruiter: [
    "dashboard.view",
    "openings.view",
    "openings.edit",
    "openings.viewClient",
    "candidates.edit",
    "candidates.contact",
    "interviews.manage",
    "talent.manage",
    "clients.view",
    "clients.edit",
    "email.send",
    "tasks.manage",
    "analytics.view",
    "applications.view",
    "applications.update",
    "applications.export",
    "resumes.download",
    "enquiries.view",
  ],
  sales: ["dashboard.view", "openings.view", "clients.view", "clients.edit", "tasks.manage", "analytics.view", "applications.view", "resumes.download", "enquiries.view", "enquiries.update"],
  viewer: ["dashboard.view", "openings.view", "applications.view", "enquiries.view"],
};

/** Every permission, in the order the role editor lists them. */
export const ALL_PERMISSIONS: readonly Permission[] = ALL;

/** Plain-language names for the role editor, grouped by area. */
export const PERMISSION_GROUPS: { title: string; items: { key: Permission; label: string }[] }[] = [
  {
    title: "Applications and candidates",
    items: [
      { key: "applications.view", label: "See applications, candidates and the pipeline" },
      { key: "applications.update", label: "Move applications, assign them and add notes" },
      { key: "resumes.download", label: "Open and download resumes" },
      { key: "applications.export", label: "Export applications (CSV and ZIP)" },
      { key: "applications.delete", label: "Delete applications" },
      { key: "candidates.edit", label: "Edit candidate profiles" },
      { key: "candidates.contact", label: "Log calls and contact with candidates" },
      { key: "email.send", label: "Email candidates from the panel" },
      { key: "candidates.export", label: "Export a candidate's data" },
      { key: "candidates.merge", label: "Merge duplicate candidates" },
      { key: "interviews.manage", label: "Schedule and update interviews" },
      { key: "talent.manage", label: "Manage talent pools and the talent bank" },
    ],
  },
  {
    title: "Openings and clients",
    items: [
      { key: "openings.view", label: "See job openings" },
      { key: "openings.edit", label: "Create and edit job openings" },
      { key: "openings.delete", label: "Delete job openings" },
      { key: "openings.viewClient", label: "See the private client name on openings" },
      { key: "clients.view", label: "See clients" },
      { key: "clients.edit", label: "Add and edit clients" },
      { key: "clients.delete", label: "Delete clients" },
      { key: "enquiries.view", label: "See website enquiries" },
      { key: "enquiries.update", label: "Update enquiries" },
    ],
  },
  {
    title: "Overview",
    items: [
      { key: "dashboard.view", label: "Dashboard (always on)" },
      { key: "tasks.manage", label: "Tasks" },
      { key: "analytics.view", label: "Analytics" },
      { key: "activity.view", label: "Activity log" },
    ],
  },
  {
    title: "Administration (Super Admin level)",
    items: [
      { key: "users.manage", label: "Add and change users and roles" },
      { key: "settings.manage", label: "Change settings and website roles" },
    ],
  },
];

export function grantsFor(role: Role): Permission[] {
  return [...GRANTS[role]];
}

export function isPermission(v: unknown): v is Permission {
  return typeof v === "string" && (ALL as readonly string[]).includes(v);
}

/** Who is asking: a built-in role, or a signed-in user whose typed-in role may carry its own permissions. */
export type Grantee = Role | string | null | undefined | { role: Role | string; permissions?: readonly string[] | null };

export function can(who: Grantee, permission: Permission) {
  if (who && typeof who === "object") {
    if (Array.isArray(who.permissions)) return who.permissions.includes(permission);
    who = who.role;
  }
  if (!who || !(who in GRANTS)) return false;
  return GRANTS[who as Role].includes(permission);
}

export function isRole(v: unknown): v is Role {
  return typeof v === "string" && (ROLES as readonly string[]).includes(v);
}
