/**
 * The roles shown on the public website: the SAP areas (grouped, shown on the
 * homepage sphere, the SAP Expertise page and the CV form) and the roles
 * candidates can pick on the Careers form. Editable in the admin panel
 * (Website roles); the lists in src/content are only the starting point.
 *
 * Shared by the browser (the editor checks as you type) and the server (the
 * authoritative check before saving, and the forms' validation).
 */
import { careerAreas } from "@/content/company";
import { sapAreaGroups } from "@/content/recruitment";

export const GROUP_ICONS = ["platform", "functional", "analytics", "infrastructure", "code", "cloud", "briefcase"] as const;
export type GroupIcon = (typeof GROUP_ICONS)[number];
export const GROUP_ICON_LABELS: Record<GroupIcon, string> = {
  platform: "Database",
  functional: "People",
  analytics: "Chart",
  infrastructure: "Server",
  code: "Code",
  cloud: "Cloud",
  briefcase: "Briefcase",
};

export type SapRole = { code: string; name: string; sphere: boolean };
export type RoleGroup = { id: string; title: string; text: string; icon: GroupIcon; roles: SapRole[] };
export type ApplyRole = { name: string; sphere: boolean };
export type SiteRoles = { groups: RoleGroup[]; positions: ApplyRole[] };

export const LIMITS = {
  groups: 12,
  rolesPerGroup: 40,
  roles: 120,
  positions: 60,
  sphere: 40,
  /** Above this the sphere gets crowded; the editor says so but still saves. */
  sphereComfortable: 24,
  code: 30,
  name: 120,
  title: 80,
  text: 200,
  position: 80,
} as const;

/** Always offered on the Careers form after the editable roles. */
export const FIXED_POSITIONS = ["Software Development Internship", "Other"] as const;
/** Always offered on the CV form after the SAP areas. */
export const FIXED_SPECIALISATIONS = ["SAP Project / Programme Management", "SAP Solution Architecture", "Other SAP area"] as const;

export function defaultSiteRoles(): SiteRoles {
  return {
    groups: sapAreaGroups.map((g) => ({
      id: g.id,
      title: g.title,
      text: g.text,
      icon: g.icon,
      roles: g.areas.map((a) => ({ code: a.code, name: a.name, sphere: true })),
    })),
    positions: careerAreas.map((name) => ({ name, sphere: false })),
  };
}

/** "FI/CO" becomes "SAP FI/CO"; a code that already says SAP is left alone. */
export function sapLabel(code: string) {
  return /^sap\b/i.test(code) ? code : `SAP ${code}`;
}

/** Labels that ride on the rotating sphere (homepage and SAP Expertise page). */
export function sphereLabels(r: SiteRoles): string[] {
  return [...r.groups.flatMap((g) => g.roles.filter((a) => a.sphere).map((a) => a.code)), ...r.positions.filter((p) => p.sphere).map((p) => p.name)];
}

/** "Position applied for" choices on the Careers form. */
export function positionChoices(r: SiteRoles): string[] {
  const names = r.positions.map((p) => p.name);
  return [...names, ...FIXED_POSITIONS.filter((f) => !names.some((n) => n.toLowerCase() === f.toLowerCase()))];
}

/** "Main SAP specialisation" choices on the CV form. */
export function specialisationChoices(r: SiteRoles): string[] {
  const labels = r.groups.flatMap((g) => g.roles.map((a) => sapLabel(a.code)));
  return [...labels, ...FIXED_SPECIALISATIONS.filter((f) => !labels.some((l) => l.toLowerCase() === f.toLowerCase()))];
}

export function totalSapRoles(r: SiteRoles) {
  return r.groups.reduce((n, g) => n + g.roles.length, 0);
}

const clean = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");

function slug(s: string) {
  return (
    s
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "group"
  );
}

/**
 * Tidy and check a role list. Errors are keyed by where they belong
 * (`groups.0.title`, `groups.1.roles.2.code`, `positions.3.name`, or `form`
 * for the list as a whole) so the editor can show each one by its field.
 */
export function parseSiteRoles(input: unknown): { data: SiteRoles; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const raw = (input && typeof input === "object" ? input : {}) as { groups?: unknown; positions?: unknown };
  const rawGroups = Array.isArray(raw.groups) ? raw.groups : [];
  const rawPositions = Array.isArray(raw.positions) ? raw.positions : [];

  const usedIds = new Set<string>();
  const codes = new Map<string, string>();
  const groups: RoleGroup[] = rawGroups.slice(0, LIMITS.groups + 1).map((g, gi) => {
    const o = (g && typeof g === "object" ? g : {}) as Record<string, unknown>;
    const title = clean(o.title);
    const text = clean(o.text);
    const icon = (GROUP_ICONS as readonly string[]).includes(String(o.icon)) ? (o.icon as GroupIcon) : "functional";
    if (title.length < 2) errors[`groups.${gi}.title`] = "Give the group a name.";
    else if (title.length > LIMITS.title) errors[`groups.${gi}.title`] = `Keep the name under ${LIMITS.title} characters.`;
    if (text.length > LIMITS.text) errors[`groups.${gi}.text`] = `Keep the description under ${LIMITS.text} characters.`;

    let id = typeof o.id === "string" && /^[a-z0-9-]{1,40}$/.test(o.id) ? o.id : slug(title);
    for (let n = 2; usedIds.has(id); n++) id = `${slug(title)}-${n}`;
    usedIds.add(id);

    const rawRoles = Array.isArray(o.roles) ? o.roles : [];
    if (rawRoles.length === 0) errors[`groups.${gi}.roles`] = "Add at least one role, or remove the group.";
    if (rawRoles.length > LIMITS.rolesPerGroup) errors[`groups.${gi}.roles`] = `A group can hold up to ${LIMITS.rolesPerGroup} roles.`;
    const roles = rawRoles.slice(0, LIMITS.rolesPerGroup + 1).map((a, ai) => {
      const r = (a && typeof a === "object" ? a : {}) as Record<string, unknown>;
      const code = clean(r.code);
      const name = clean(r.name);
      const key = `groups.${gi}.roles.${ai}`;
      if (!code) errors[`${key}.code`] = "Enter a short name, such as FI/CO.";
      else if (code.length > LIMITS.code) errors[`${key}.code`] = `Keep it under ${LIMITS.code} characters; it has to fit on the sphere.`;
      else if (codes.has(code.toLowerCase())) errors[`${key}.code`] = `${code} is already listed under ${codes.get(code.toLowerCase())}.`;
      else codes.set(code.toLowerCase(), title || "another group");
      if (name.length > LIMITS.name) errors[`${key}.name`] = `Keep the description under ${LIMITS.name} characters.`;
      return { code, name, sphere: r.sphere === true };
    });
    return { id, title, text, icon, roles };
  });
  if (groups.length === 0) errors["groups"] = "Add at least one group of SAP areas.";
  if (groups.length > LIMITS.groups) errors["groups"] = `Up to ${LIMITS.groups} groups.`;
  if (totalSapRoles({ groups, positions: [] }) > LIMITS.roles) errors["groups"] = `Up to ${LIMITS.roles} SAP areas in all.`;

  const names = new Set<string>();
  const positions: ApplyRole[] = rawPositions.slice(0, LIMITS.positions + 1).map((p, pi) => {
    const o = (p && typeof p === "object" ? p : {}) as Record<string, unknown>;
    const name = clean(o.name);
    if (name.length < 2) errors[`positions.${pi}.name`] = "Enter the role's name.";
    else if (name.length > LIMITS.position) errors[`positions.${pi}.name`] = `Keep it under ${LIMITS.position} characters.`;
    else if (names.has(name.toLowerCase())) errors[`positions.${pi}.name`] = `${name} is listed twice.`;
    names.add(name.toLowerCase());
    return { name, sphere: o.sphere === true };
  });
  if (positions.length === 0) errors["positions"] = "Add at least one role candidates can apply for.";
  if (positions.length > LIMITS.positions) errors["positions"] = `Up to ${LIMITS.positions} roles.`;

  const data = { groups: groups.slice(0, LIMITS.groups), positions: positions.slice(0, LIMITS.positions) };
  const onSphere = sphereLabels(data).length;
  if (onSphere === 0) errors["form"] = "Choose at least one role to show on the homepage sphere.";
  if (onSphere > LIMITS.sphere) errors["form"] = `Up to ${LIMITS.sphere} roles fit on the sphere; ${onSphere} are ticked.`;
  return { data, errors };
}
