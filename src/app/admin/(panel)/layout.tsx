import { getSettings } from "@/lib/data/settings";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth/session";
import { can, ROLE_LABELS, type Permission } from "@/lib/auth/permissions";
import { AdminNav, type NavGroup, type NavItem } from "@/components/admin/AdminNav";
import { Toaster } from "@/components/admin/Toaster";
import { TableLabels } from "@/components/admin/TableLabels";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { Bell } from "lucide-react";
import { unreadCount } from "@/lib/data/notifications";
import { signOutAction } from "../actions/auth";

const NAV: { label: string; items: (NavItem & { perm: Permission })[] }[] = [
  {
    label: "Overview",
    items: [
      { href: "/admin", label: "Dashboard", icon: "dashboard", perm: "dashboard.view" },
      { href: "/admin/my-work", label: "My work", icon: "mywork", perm: "applications.view" },
      { href: "/admin/analytics", label: "Analytics", icon: "analytics", perm: "analytics.view" },
    ],
  },
  {
    label: "Recruitment",
    items: [
      { href: "/admin/pipeline", label: "Pipeline", icon: "pipeline", perm: "applications.view" },
      { href: "/admin/applications", label: "Applications", icon: "applications", perm: "applications.view" },
      { href: "/admin/interviews", label: "Interviews", icon: "interviews", perm: "applications.view" },
      { href: "/admin/tasks", label: "Tasks", icon: "tasks", perm: "dashboard.view" },
    ],
  },
  {
    label: "People",
    items: [
      { href: "/admin/candidates", label: "Candidates", icon: "candidates", perm: "applications.view" },
      { href: "/admin/talent-pools", label: "Talent pools", icon: "pools", perm: "applications.view" },
    ],
  },
  {
    label: "Business",
    items: [
      { href: "/admin/clients", label: "Clients", icon: "clients", perm: "clients.view" },
      { href: "/admin/openings", label: "Job Openings", icon: "openings", perm: "openings.view" },
      { href: "/admin/website-roles", label: "Website roles", icon: "roles", perm: "settings.manage" },
      { href: "/admin/enquiries", label: "Enquiries", icon: "enquiries", perm: "enquiries.view" },
    ],
  },
  {
    label: "Admin",
    items: [
      { href: "/admin/users", label: "Users", icon: "users", perm: "users.manage" },
      { href: "/admin/activity", label: "Activity", icon: "activity", perm: "activity.view" },
      { href: "/admin/settings", label: "Settings", icon: "settings", perm: "settings.manage" },
    ],
  },
];

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const me = await requireAdmin();
  if (me.mustChangePassword) redirect("/admin/change-password");
  if (me.role === "super_admin" && !me.mfaEnabled && (await getSettings()).requireMfaForSuperAdmins) redirect("/admin/security?required=1");
  const groups: NavGroup[] = NAV.map((g) => ({
    label: g.label,
    items: g.items.filter((n) => can(me, n.perm)).map((n) => ({ href: n.href, label: n.label, icon: n.icon })),
  })).filter((g) => g.items.length);
  const unread = await unreadCount(me.id).catch(() => 0);
  const initials = me.name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-line bg-card/95 backdrop-blur">
        <div className="flex h-16 items-center gap-3 px-4 sm:px-6">
          <AdminNav groups={groups} mode="drawer" />
          <Link href="/admin" className="flex shrink-0 items-center gap-2.5" aria-label="Admin dashboard">
            <Image src="/brand/vmr-cloud-logo.png" alt="" width={624} height={115} className="h-8 w-auto" priority />
            <span className="hidden rounded-md bg-brand-50 px-1.5 py-0.5 text-[0.7rem] font-bold uppercase tracking-wider text-brand-600 sm:inline">Admin</span>
          </Link>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle className="!size-9" />
            <Link
              href="/admin/notifications"
              className="relative grid size-9 place-items-center rounded-full border border-line text-ink-soft hover:border-brand-300 hover:text-ink"
              aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
            >
              <Bell aria-hidden className="size-4" />
              {unread > 0 && (
                <span aria-hidden className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-accent-600 px-1 text-[0.65rem] font-bold leading-none text-white">
                  {unread > 99 ? "99+" : unread}
                </span>
              )}
            </Link>
            <details className="relative">
              <summary className="flex cursor-pointer list-none items-center gap-2 rounded-full border border-line py-1 pl-1 pr-3 hover:border-brand-300 [&::-webkit-details-marker]:hidden">
                <span className="grid size-7 place-items-center rounded-full bg-btn text-xs font-bold text-white">{initials}</span>
                <span className="hidden max-w-32 truncate text-sm font-medium sm:inline">{me.name}</span>
              </summary>
              <div className="absolute right-0 mt-2 w-60 rounded-xl border border-line bg-card p-2 shadow-[var(--shadow-lift)]">
                <div className="px-3 py-2">
                  <p className="truncate text-sm font-semibold">{me.name}</p>
                  <p className="truncate text-xs text-muted">{me.email}</p>
                  <p className="mt-1 text-xs font-medium text-brand-600">{me.roleName ?? ROLE_LABELS[me.role]}</p>
                </div>
                <a href="/" target="_blank" rel="noreferrer" className="block rounded-lg px-3 py-2 text-sm hover:bg-surface">
                  View website
                </a>
                <Link href="/admin/change-password" className="block rounded-lg px-3 py-2 text-sm hover:bg-surface">
                  Change password
                </Link>
                <Link href="/admin/security" className="block rounded-lg px-3 py-2 text-sm hover:bg-surface">
                  Two-step sign-in {me.mfaEnabled ? <span className="text-xs text-emerald-600">(on)</span> : <span className="text-xs text-muted">(off)</span>}
                </Link>
                <form action={signOutAction}>
                  <button type="submit" className="w-full rounded-lg px-3 py-2 text-left text-sm text-accent-600 hover:bg-surface">
                    Sign out
                  </button>
                </form>
              </div>
            </details>
          </div>
        </div>
      </header>
      <div className="flex">
        <AdminNav groups={groups} mode="sidebar" />
        <main className="min-w-0 flex-1 px-4 py-7 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-[1360px]">{children}</div>
        </main>
      </div>
      <Toaster />
      <TableLabels />
    </>
  );
}
