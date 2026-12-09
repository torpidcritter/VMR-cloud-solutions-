"use client";

import { ActionForm, FieldError, SubmitButton } from "@/components/admin/forms";
import { PermissionPicker } from "@/components/admin/PermissionPicker";
import { ROLE_DESCRIPTION_MAX, ROLE_NAME_MAX } from "@/lib/team-roles";
import { updateTeamRoleAction } from "../../actions/users";

/** Rename a typed-in role or change what it can access. */
export function TeamRoleForm({ role }: { role: { id: string; name: string; access: string; description: string; permissions: string[]; people: number } }) {
  const id = `tr-${role.id.slice(0, 8)}`;
  return (
    <ActionForm action={updateTeamRoleAction} className="grid gap-3">
      {(state) => (
        <>
          <input type="hidden" name="id" value={role.id} />
          <div>
            <label htmlFor={`${id}-name`} className="a-label">
              Name
            </label>
            <input id={`${id}-name`} name="name" defaultValue={role.name} maxLength={ROLE_NAME_MAX} aria-invalid={!!state.errors?.name} className="a-field" />
            <FieldError error={state.errors?.name} />
          </div>
          <PermissionPicker idPrefix={`${id}-`} defaultAccess={role.access} defaultPermissions={role.permissions} error={state.errors?.access} />
          {role.people > 0 && (
            <p className="text-xs text-muted">
              Changes apply straight away to the {role.people} {role.people === 1 ? "person" : "people"} with this role.
            </p>
          )}
          <div>
            <label htmlFor={`${id}-description`} className="a-label">
              Short description <span className="font-normal text-muted">(optional)</span>
            </label>
            <input id={`${id}-description`} name="description" defaultValue={role.description} maxLength={ROLE_DESCRIPTION_MAX} className="a-field" />
          </div>
          <div>
            <SubmitButton className="a-btn">Save role</SubmitButton>
          </div>
        </>
      )}
    </ActionForm>
  );
}
