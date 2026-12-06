"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Plus, RotateCcw, Trash2 } from "lucide-react";
import { ActionForm, SubmitButton, useConfirm, type ActionState } from "@/components/admin/forms";
import { GlobeVisual } from "@/components/sections/GlobeVisual";
import {
  FIXED_POSITIONS,
  GROUP_ICONS,
  GROUP_ICON_LABELS,
  LIMITS,
  parseSiteRoles,
  sapLabel,
  sphereLabels,
  type GroupIcon,
  type SiteRoles,
} from "@/lib/site-roles";
import { saveSiteRolesAction } from "../../actions/site-roles";

const ICON_BTN = "grid size-8 place-items-center rounded-md text-muted transition-colors hover:bg-surface-2 hover:text-ink disabled:pointer-events-none disabled:opacity-35";

function move<T>(list: T[], i: number, by: -1 | 1): T[] {
  const j = i + by;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

function RowButtons({ label, index, count, onMove, onRemove }: { label: string; index: number; count: number; onMove: (by: -1 | 1) => void; onRemove: () => void }) {
  return (
    <div className="flex items-center gap-0.5">
      <button type="button" className={ICON_BTN} aria-label={`Move ${label} up`} title="Move up" disabled={index === 0} onClick={() => onMove(-1)}>
        <ArrowUp aria-hidden className="size-4" />
      </button>
      <button type="button" className={ICON_BTN} aria-label={`Move ${label} down`} title="Move down" disabled={index === count - 1} onClick={() => onMove(1)}>
        <ArrowDown aria-hidden className="size-4" />
      </button>
      <button type="button" className={`${ICON_BTN} hover:!text-accent-600`} aria-label={`Remove ${label}`} title="Remove" onClick={onRemove}>
        <Trash2 aria-hidden className="size-4" />
      </button>
    </div>
  );
}

function Err({ children, id }: { children?: ReactNode; id?: string }) {
  if (!children) return null;
  return (
    <p id={id} className="mt-1 text-xs text-accent-600 dark:text-accent-400">
      {children}
    </p>
  );
}

/** Marks the current list as saved once the server says so. */
function OnSaved({ state, onSaved }: { state: ActionState; onSaved: () => void }) {
  useEffect(() => {
    if (state.ok) onSaved();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  return null;
}

export function RolesEditor({ initial, defaults }: { initial: SiteRoles; defaults: SiteRoles }) {
  const [roles, setRoles] = useState<SiteRoles>(initial);
  const [saved, setSaved] = useState(() => JSON.stringify(initial));
  const [showErrors, setShowErrors] = useState(false);
  const { ask, node } = useConfirm();

  const json = JSON.stringify(roles);
  const dirty = json !== saved;
  const { errors } = useMemo(() => parseSiteRoles(roles), [roles]);
  const shown = showErrors ? errors : {};
  const errorCount = Object.keys(errors).length;
  const labels = useMemo(() => sphereLabels(roles), [roles]);
  // The sphere redraws when its labels change, not on every keystroke elsewhere.
  const labelKey = labels.join("\u0000");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sphereItems = useMemo(() => labels, [labelKey]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const setGroup = (gi: number, patch: Partial<SiteRoles["groups"][number]>) =>
    setRoles((r) => ({ ...r, groups: r.groups.map((g, i) => (i === gi ? { ...g, ...patch } : g)) }));
  const setSap = (gi: number, ai: number, patch: Partial<SiteRoles["groups"][number]["roles"][number]>) =>
    setRoles((r) => ({ ...r, groups: r.groups.map((g, i) => (i === gi ? { ...g, roles: g.roles.map((a, j) => (j === ai ? { ...a, ...patch } : a)) } : g)) }));
  const setPos = (pi: number, patch: Partial<SiteRoles["positions"][number]>) =>
    setRoles((r) => ({ ...r, positions: r.positions.map((p, i) => (i === pi ? { ...p, ...patch } : p)) }));

  const totalSap = roles.groups.reduce((n, g) => n + g.roles.length, 0);

  return (
    <ActionForm action={saveSiteRolesAction} className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      {(state) => (
        <>
          <OnSaved state={state} onSaved={() => setSaved(json)} />
          <input type="hidden" name="roles" value={json} />
          {node}

          <div className="grid min-w-0 content-start gap-6">
            {/* SAP areas */}
            <section className="grid gap-4" aria-labelledby="sap-areas-h">
              <div>
                <h2 id="sap-areas-h" className="text-base font-semibold">
                  SAP areas
                </h2>
                <p className="mt-1 text-sm text-muted">
                  Shown on the SAP Expertise page in these groups and offered as the &ldquo;main SAP specialisation&rdquo; on the Upload CV form. Tick{" "}
                  <span className="font-medium text-ink">Sphere</span> to show one on the homepage sphere.
                </p>
                <Err>{shown.groups}</Err>
              </div>

              {roles.groups.map((g, gi) => (
                <section key={gi} className="card grid gap-4 p-5" aria-label={g.title || `Group ${gi + 1}`}>
                  <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_9rem_auto] sm:items-start">
                    <div>
                      <label htmlFor={`g${gi}-title`} className="a-label">
                        Group name
                      </label>
                      <input
                        id={`g${gi}-title`}
                        className="a-field"
                        value={g.title}
                        maxLength={LIMITS.title}
                        aria-invalid={!!shown[`groups.${gi}.title`]}
                        onChange={(e) => setGroup(gi, { title: e.target.value })}
                      />
                      <Err>{shown[`groups.${gi}.title`]}</Err>
                    </div>
                    <div>
                      <label htmlFor={`g${gi}-icon`} className="a-label">
                        Icon
                      </label>
                      <select id={`g${gi}-icon`} className="a-field" value={g.icon} onChange={(e) => setGroup(gi, { icon: e.target.value as GroupIcon })}>
                        {GROUP_ICONS.map((ic) => (
                          <option key={ic} value={ic}>
                            {GROUP_ICON_LABELS[ic]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:pt-6">
                      <RowButtons
                        label={`group ${g.title || gi + 1}`}
                        index={gi}
                        count={roles.groups.length}
                        onMove={(by) => setRoles((r) => ({ ...r, groups: move(r.groups, gi, by) }))}
                        onRemove={async () => {
                          if (g.roles.length > 0 && !(await ask(`Remove "${g.title || "this group"}"?`, `Its ${g.roles.length} SAP area${g.roles.length === 1 ? "" : "s"} will come off the website when you save.`))) return;
                          setRoles((r) => ({ ...r, groups: r.groups.filter((_, i) => i !== gi) }));
                        }}
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor={`g${gi}-text`} className="a-label">
                      Short description
                    </label>
                    <input
                      id={`g${gi}-text`}
                      className="a-field"
                      value={g.text}
                      maxLength={LIMITS.text}
                      aria-invalid={!!shown[`groups.${gi}.text`]}
                      onChange={(e) => setGroup(gi, { text: e.target.value })}
                    />
                    <Err>{shown[`groups.${gi}.text`]}</Err>
                  </div>

                  <div>
                    <div className="hidden grid-cols-[9rem_minmax(0,1fr)_4rem_6.5rem] gap-2 px-0.5 pb-1 text-xs font-medium text-muted sm:grid">
                      <span>Short name</span>
                      <span>What it covers</span>
                      <span className="text-center">Sphere</span>
                      <span />
                    </div>
                    <ul className="grid gap-2">
                      {g.roles.map((a, ai) => {
                        const key = `groups.${gi}.roles.${ai}`;
                        return (
                          <li key={ai} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 rounded-lg border border-line p-2 sm:grid-cols-[9rem_minmax(0,1fr)_4rem_6.5rem] sm:items-start sm:border-0 sm:p-0">
                            <div>
                              <input
                                className="a-field"
                                aria-label={`Short name, row ${ai + 1} of ${g.title || "group"}`}
                                placeholder="e.g. FI/CO"
                                value={a.code}
                                maxLength={LIMITS.code}
                                aria-invalid={!!shown[`${key}.code`]}
                                onChange={(e) => setSap(gi, ai, { code: e.target.value })}
                              />
                              <Err>{shown[`${key}.code`]}</Err>
                            </div>
                            <div className="col-span-2 row-start-2 sm:col-span-1 sm:row-start-auto">
                              <input
                                className="a-field"
                                aria-label={`What ${a.code || "this role"} covers`}
                                placeholder="e.g. Finance & Controlling"
                                value={a.name}
                                maxLength={LIMITS.name}
                                aria-invalid={!!shown[`${key}.name`]}
                                onChange={(e) => setSap(gi, ai, { name: e.target.value })}
                              />
                              <Err>{shown[`${key}.name`]}</Err>
                            </div>
                            <label className="col-start-1 row-start-3 flex items-center gap-2 text-sm sm:col-start-auto sm:row-start-auto sm:h-10 sm:justify-center">
                              <input type="checkbox" className="size-4" checked={a.sphere} onChange={(e) => setSap(gi, ai, { sphere: e.target.checked })} />
                              <span className="sm:sr-only">Show {a.code || "this role"} on the sphere</span>
                            </label>
                            <div className="col-start-2 row-start-1 sm:col-start-auto sm:row-start-auto sm:pt-1">
                              <RowButtons
                                label={a.code || `row ${ai + 1}`}
                                index={ai}
                                count={g.roles.length}
                                onMove={(by) => setGroup(gi, { roles: move(g.roles, ai, by) })}
                                onRemove={() => setGroup(gi, { roles: g.roles.filter((_, j) => j !== ai) })}
                              />
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                    <Err>{shown[`groups.${gi}.roles`]}</Err>
                    <button
                      type="button"
                      className="a-btn mt-3"
                      disabled={g.roles.length >= LIMITS.rolesPerGroup}
                      onClick={() => setGroup(gi, { roles: [...g.roles, { code: "", name: "", sphere: true }] })}
                    >
                      <Plus aria-hidden className="size-4" /> Add SAP area
                    </button>
                  </div>
                </section>
              ))}

              <div>
                <button
                  type="button"
                  className="a-btn"
                  disabled={roles.groups.length >= LIMITS.groups}
                  onClick={() => setRoles((r) => ({ ...r, groups: [...r.groups, { id: "", title: "", text: "", icon: "functional", roles: [{ code: "", name: "", sphere: true }] }] }))}
                >
                  <Plus aria-hidden className="size-4" /> Add group
                </button>
              </div>
            </section>

            {/* Careers form roles */}
            <section className="card grid gap-4 p-5" aria-labelledby="positions-h">
              <div>
                <h2 id="positions-h" className="text-base font-semibold">
                  Roles candidates can apply for
                </h2>
                <p className="mt-1 text-sm text-muted">
                  The &ldquo;Position applied for&rdquo; list on the Careers page form, and the &ldquo;career areas&rdquo; shown there when no job is published.{" "}
                  {FIXED_POSITIONS.map((f) => `“${f}”`).join(" and ")} are always added at the end.
                </p>
                <Err>{shown.positions}</Err>
              </div>
              <ul className="grid gap-2">
                {roles.positions.map((p, pi) => (
                  <li key={pi} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-start gap-2">
                    <div>
                      <input
                        className="a-field"
                        aria-label={`Role ${pi + 1}`}
                        placeholder="e.g. SAP Basis Administrator"
                        value={p.name}
                        maxLength={LIMITS.position}
                        aria-invalid={!!shown[`positions.${pi}.name`]}
                        onChange={(e) => setPos(pi, { name: e.target.value })}
                      />
                      <Err>{shown[`positions.${pi}.name`]}</Err>
                    </div>
                    <label className="flex h-10 items-center gap-1.5 text-sm" title="Show on the homepage sphere">
                      <input type="checkbox" className="size-4" checked={p.sphere} onChange={(e) => setPos(pi, { sphere: e.target.checked })} />
                      Sphere
                    </label>
                    <div className="pt-1">
                      <RowButtons
                        label={p.name || `role ${pi + 1}`}
                        index={pi}
                        count={roles.positions.length}
                        onMove={(by) => setRoles((r) => ({ ...r, positions: move(r.positions, pi, by) }))}
                        onRemove={() => setRoles((r) => ({ ...r, positions: r.positions.filter((_, i) => i !== pi) }))}
                      />
                    </div>
                  </li>
                ))}
              </ul>
              <div>
                <button
                  type="button"
                  className="a-btn"
                  disabled={roles.positions.length >= LIMITS.positions}
                  onClick={() => setRoles((r) => ({ ...r, positions: [...r.positions, { name: "", sphere: false }] }))}
                >
                  <Plus aria-hidden className="size-4" /> Add role
                </button>
              </div>
            </section>
          </div>

          {/* Preview and save */}
          <aside className="min-w-0 lg:sticky lg:top-20 lg:self-start" aria-label="Preview and save">
            <div className="card grid gap-4 p-5">
              <div>
                <h2 className="text-sm font-semibold">Homepage sphere</h2>
                <p className="mt-1 text-xs text-muted">A live preview of the labels on the sphere.</p>
              </div>
              <GlobeVisual items={sphereItems} className="max-w-[18rem]" />
              <p className={`text-sm ${labels.length > LIMITS.sphereComfortable ? "text-amber-700 dark:text-amber-300" : "text-muted"}`}>
                {labels.length} label{labels.length === 1 ? "" : "s"} on the sphere
                {labels.length > LIMITS.sphereComfortable && labels.length <= LIMITS.sphere && <>. Above {LIMITS.sphereComfortable} it starts to look crowded.</>}
              </p>
              <Err>{shown.form}</Err>
              <p className="text-xs text-muted">
                {totalSap} SAP area{totalSap === 1 ? "" : "s"} in {roles.groups.length} group{roles.groups.length === 1 ? "" : "s"}, {roles.positions.length} role
                {roles.positions.length === 1 ? "" : "s"} on the Careers form.
                {roles.groups[0]?.roles[0]?.code ? <> The CV form lists them as &ldquo;{sapLabel(roles.groups[0].roles[0].code)}&rdquo; and so on.</> : null}
              </p>
              <div className="grid gap-2">
                <span
                  onClickCapture={(e) => {
                    if (errorCount) {
                      e.preventDefault();
                      e.stopPropagation();
                      setShowErrors(true);
                    }
                  }}
                  className="grid"
                >
                  <SubmitButton className="a-btn a-btn-primary justify-center">Save and publish</SubmitButton>
                </span>
                {showErrors && errorCount > 0 && (
                  <p role="alert" className="text-xs text-accent-600 dark:text-accent-400">
                    {errorCount} thing{errorCount === 1 ? " needs" : "s need"} fixing first. {errorCount === 1 ? "It's" : "They're"} marked in red.
                  </p>
                )}
                <p className="text-xs text-muted">{dirty ? "You have unsaved changes." : "Everything is saved."} The website changes as soon as you save.</p>
                <button
                  type="button"
                  className="a-btn justify-center"
                  disabled={!dirty}
                  onClick={() => {
                    setRoles(JSON.parse(saved));
                    setShowErrors(false);
                  }}
                >
                  Undo unsaved changes
                </button>
                <button
                  type="button"
                  className="a-btn justify-center"
                  onClick={async () => {
                    if (await ask("Start from the built-in list?", "The editor is filled with the original roles. Nothing changes on the website until you save.")) {
                      setRoles(defaults);
                      setShowErrors(false);
                    }
                  }}
                >
                  <RotateCcw aria-hidden className="size-4" /> Built-in list
                </button>
              </div>
            </div>
          </aside>
        </>
      )}
    </ActionForm>
  );
}
