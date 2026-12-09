import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth/session";
import { ROLE_LABELS, ROLES } from "@/lib/auth/permissions";
import { listAdmins } from "@/lib/data/users";
import { listTeamRoles } from "@/lib/data/team-roles";
import { builtInChoices, ROLE_HELP, roleLabel } from "@/lib/team-roles";
import { ConfirmButton } from "@/components/admin/forms";
import { Badge, PageHeader, Panel, formatDateTime } from "@/components/admin/ui";
import { InviteForm } from "./InviteForm";
import { TeamRoleForm } from "./TeamRoleForm";
import { deleteTeamRoleAction } from "../../actions/users";

export const metadata: Metadata = { title: "Users" };

export default async function UsersPage() {
  const me = await requireAdmin("users.manage");
  const [users, teamRoles] = await Promise.all([listAdmins(), listTeamRoles()]);
  const now = new Date();
  return (
    <>
      <PageHeader title="Users" description="People who can sign in to the admin panel, and what each can do." />
      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <div className="card overflow-x-auto">
          <table className="a-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                <th>Status</th>
                <th>Last sign-in</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <Link href={`/admin/users/${u.id}`} className="font-medium hover:text-brand-600">
                      {u.name}
                    </Link>
                    {u.id === me.id && <span className="ml-2 text-xs text-muted">(you)</span>}
                    <div className="text-xs text-muted">{u.email}</div>
                  </td>
                  <td className="whitespace-nowrap">
                    {roleLabel(u)}
                    {u.role_name && <div className="text-xs text-muted">Works like {ROLE_LABELS[u.role]}</div>}
                  </td>
                  <td className="whitespace-nowrap">
                    {!u.active ? (
                      <Badge tone="grey">Deactivated</Badge>
                    ) : u.locked_until && new Date(u.locked_until) > now ? (
                      <Badge tone="red">Locked</Badge>
                    ) : u.must_change_password ? (
                      <Badge tone="amber">Invited</Badge>
                    ) : (
                      <Badge tone="green">Active</Badge>
                    )}
                  </td>
                  <td className="whitespace-nowrap text-muted">{u.last_login_at ? formatDateTime(u.last_login_at) : "Never"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="grid content-start gap-6">
          <Panel title="Add a user">
            <InviteForm choices={[...builtInChoices(), ...teamRoles]} />
          </Panel>
          <Panel title="Roles">
            <p className="mb-3 text-sm text-muted">
              Type any role when adding a user. A new role is kept here for next time, with exactly the permissions you tick for it. These four are built in:
            </p>
            <dl className="grid gap-3 text-sm">
              {ROLES.map((r) => (
                <div key={r}>
                  <dt className="font-semibold">{ROLE_LABELS[r]}</dt>
                  <dd className="text-muted">{ROLE_HELP[r]}</dd>
                </div>
              ))}
            </dl>
            {teamRoles.length > 0 && (
              <div className="mt-5 border-t border-line pt-4">
                <h3 className="text-sm font-semibold">Your team&apos;s roles</h3>
                <ul className="mt-3 grid gap-2">
                  {teamRoles.map((t) => (
                    <li key={t.id} className="rounded-lg border border-line">
                      <details>
                        <summary className="flex cursor-pointer list-none items-start justify-between gap-3 px-3 py-2.5 text-sm">
                          <span>
                            <span className="font-medium">{t.name}</span>
                            <span className="block text-xs text-muted">
                              Works like {ROLE_LABELS[t.access]} · {t.permissions.length} permissions · {t.people} {t.people === 1 ? "person" : "people"}
                              {t.description ? ` · ${t.description}` : ""}
                            </span>
                          </span>
                          <span className="shrink-0 text-xs font-medium text-brand-600">Edit</span>
                        </summary>
                        <div className="grid gap-3 border-t border-line p-3">
                          <TeamRoleForm role={t} />
                          {t.people === 0 ? (
                            <ConfirmButton
                              action={deleteTeamRoleAction}
                              hidden={{ id: t.id }}
                              className="a-btn a-btn-danger justify-self-start"
                              title={`Remove "${t.name}"?`}
                              confirmLabel="Remove role"
                              confirm="It comes off the list. Nobody has this role now, so no one's access changes."
                            >
                              Remove role
                            </ConfirmButton>
                          ) : (
                            <p className="text-xs text-muted">To remove this role, first give its {t.people === 1 ? "person" : "people"} another role.</p>
                          )}
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
