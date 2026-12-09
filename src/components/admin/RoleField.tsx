"use client";

import { useState } from "react";
import { FieldError } from "@/components/admin/forms";
import { PermissionPicker } from "@/components/admin/PermissionPicker";
import { findRoleChoice, ROLE_DESCRIPTION_MAX, ROLE_HELP, ROLE_NAME_MAX, tidyRoleName, type RoleChoice } from "@/lib/team-roles";

/**
 * The Role box on the user forms: type any role, or pick one from the list.
 * A name that isn't known yet asks what it can access, and is kept for next time.
 */
export function RoleField({
  choices,
  defaultValue = "",
  defaultAccess = "",
  defaultDescription = "",
  errors = {},
}: {
  choices: RoleChoice[];
  defaultValue?: string;
  defaultAccess?: string;
  defaultDescription?: string;
  errors?: Record<string, string>;
}) {
  const [value, setValue] = useState(defaultValue);
  const typed = tidyRoleName(value);
  const known = typed ? findRoleChoice(typed, choices.filter((c) => c.id)) : null;
  const isNew = typed.length >= 2 && !known;
  return (
    <div className="grid gap-3">
      <div>
        <label htmlFor="role" className="a-label">
          Role
        </label>
        <input
          id="role"
          name="role"
          list="role-choices"
          autoComplete="off"
          maxLength={ROLE_NAME_MAX}
          placeholder="Type a role, e.g. Talent Lead"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-invalid={!!errors.role}
          aria-describedby="role-hint"
          className="a-field"
        />
        <datalist id="role-choices">
          {choices.map((c) => (
            <option key={c.name} value={c.name} />
          ))}
        </datalist>
        <FieldError error={errors.role} />
        {!errors.role && (
          <p id="role-hint" className="mt-1 text-xs text-muted">
            {known
              ? known.id
                ? `${known.permissions.length} permissions${known.description ? `. ${known.description}` : ""}. Change them under Roles.`
                : ROLE_HELP[known.access]
              : isNew
                ? "A new role. It will be added to the list for next time."
                : "Pick from the list or type a new one."}
          </p>
        )}
      </div>
      {isNew && (
        <div className="grid gap-3 rounded-lg border border-dashed border-line-strong p-3">
          <p className="text-sm font-medium">Set up the new role &ldquo;{typed}&rdquo;</p>
          <PermissionPicker idPrefix="" defaultAccess={defaultAccess} error={errors.access} />
          <div>
            <label htmlFor="roleDescription" className="a-label">
              Short description <span className="font-normal text-muted">(optional)</span>
            </label>
            <input id="roleDescription" name="roleDescription" maxLength={ROLE_DESCRIPTION_MAX} defaultValue={defaultDescription} className="a-field" />
          </div>
        </div>
      )}
    </div>
  );
}
