"use client";

import { useState } from "react";
import { FieldError } from "@/components/admin/forms";
import { grantsFor, isRole, PERMISSION_GROUPS, ROLE_LABELS, ROLES, type Permission } from "@/lib/auth/permissions";

/**
 * "Works like" plus a checklist of permissions. Choosing a starting role ticks
 * what that role can do; any box can then be ticked or unticked.
 */
export function PermissionPicker({
  idPrefix,
  defaultAccess = "",
  defaultPermissions,
  error,
}: {
  idPrefix: string;
  defaultAccess?: string;
  defaultPermissions?: readonly string[];
  error?: string;
}) {
  const [access, setAccess] = useState(defaultAccess);
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(defaultPermissions ?? (isRole(defaultAccess) ? grantsFor(defaultAccess) : [])));
  const toggle = (p: Permission, on: boolean) =>
    setTicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(p);
      else next.delete(p);
      return next;
    });
  return (
    <div className="grid gap-3">
      <div>
        <label htmlFor={`${idPrefix}access`} className="a-label">
          Works like
        </label>
        <select
          id={`${idPrefix}access`}
          name="access"
          value={access}
          aria-invalid={!!error}
          className="a-field"
          onChange={(e) => {
            setAccess(e.target.value);
            if (isRole(e.target.value)) setTicked(new Set(grantsFor(e.target.value)));
          }}
        >
          <option value="" disabled>
            Choose a starting point…
          </option>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </select>
        <FieldError error={error} />
        <p className="mt-1 text-xs text-muted">Ticks what that role can do. Change any box below. It also decides who counts as a recruiter or a Super Admin.</p>
      </div>
      {isRole(access) && (
        <fieldset className="grid gap-3">
          <legend className="a-label">What this role can do</legend>
          {PERMISSION_GROUPS.map((g) => (
            <div key={g.title}>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">{g.title}</p>
              <ul className="mt-1.5 grid gap-1">
                {g.items.map((i) => {
                  const fixed = i.key === "dashboard.view";
                  return (
                    <li key={i.key}>
                      <label className="flex items-start gap-2 text-sm">
                        <input
                          type="checkbox"
                          name="permissions"
                          value={i.key}
                          className="mt-0.5 size-4 accent-[var(--color-btn)]"
                          checked={fixed || ticked.has(i.key)}
                          disabled={fixed}
                          onChange={(e) => toggle(i.key, e.target.checked)}
                        />
                        <span>{i.label}</span>
                      </label>
                      {fixed && <input type="hidden" name="permissions" value={i.key} />}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </fieldset>
      )}
    </div>
  );
}
