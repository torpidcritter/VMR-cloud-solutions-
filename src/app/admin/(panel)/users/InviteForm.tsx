"use client";

import { ActionForm, FieldError, SubmitButton } from "@/components/admin/forms";
import { RoleField } from "@/components/admin/RoleField";
import type { RoleChoice } from "@/lib/team-roles";
import { inviteUserAction } from "../../actions/users";

export function InviteForm({ choices }: { choices: RoleChoice[] }) {
  return (
    <ActionForm action={inviteUserAction} className="grid gap-3" resetOnSuccess>
      {(state) => (
        <>
          <div>
            <label htmlFor="name" className="a-label">
              Name
            </label>
            <input id="name" name="name" defaultValue={state.data?.name} aria-invalid={!!state.errors?.name} className="a-field" />
            <FieldError error={state.errors?.name} />
          </div>
          <div>
            <label htmlFor="email" className="a-label">
              Email
            </label>
            <input id="email" name="email" type="email" defaultValue={state.data?.email} aria-invalid={!!state.errors?.email} className="a-field" />
            <FieldError error={state.errors?.email} />
          </div>
          <RoleField
            key={state.ok ? state.message : "form"}
            choices={choices}
            defaultValue={state.ok ? "" : state.data?.role}
            defaultAccess={state.data?.access}
            defaultDescription={state.data?.roleDescription}
            errors={state.errors}
          />
          <p className="text-xs text-muted">A temporary password is shown once after you add them. They must change it at first sign-in.</p>
          <div>
            <SubmitButton pendingLabel="Adding…">Add user</SubmitButton>
          </div>
        </>
      )}
    </ActionForm>
  );
}
