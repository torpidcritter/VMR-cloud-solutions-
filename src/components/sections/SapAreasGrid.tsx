import { BriefcaseBusiness, ChartColumn, Cloud, Code2, Database, ServerCog, Users, type LucideIcon } from "lucide-react";
import { getSiteRoles } from "@/lib/data/site-roles";
import { sapLabel, type GroupIcon, type RoleGroup } from "@/lib/site-roles";

/* SAP areas we recruit for. A server component: it reads the list edited in the admin panel. */

const groupIcons: Record<GroupIcon, LucideIcon> = {
  platform: Database,
  functional: Users,
  analytics: ChartColumn,
  infrastructure: ServerCog,
  code: Code2,
  cloud: Cloud,
  briefcase: BriefcaseBusiness,
};

/** The SAP areas as edited in the admin panel (Website roles). */
export async function SapAreasGrid({ dark = false, groups }: { dark?: boolean; groups?: RoleGroup[] }) {
  const list = groups ?? (await getSiteRoles()).groups;
  const border = dark ? "border-white/10" : "border-line";
  return (
    <div className={`overflow-hidden rounded-2xl border ${border}`}>
      {list.map((g, gi) => {
        const Icon = groupIcons[g.icon] ?? Users;
        return (
          <section
            key={g.id}
            aria-labelledby={`sap-group-${g.id}`}
            data-reveal
            style={{ ["--reveal-delay" as string]: `${gi * 70}ms` }}
            className={`grid lg:grid-cols-12 ${gi > 0 ? `border-t ${border}` : ""}`}
          >
            <header className={`flex gap-4 border-b p-6 md:p-7 lg:col-span-4 lg:border-b-0 lg:border-r ${border} ${dark ? "bg-white/[0.03]" : "bg-surface"}`}>
              <Icon aria-hidden className={`mt-0.5 size-5 shrink-0 ${dark ? "text-sky-brand" : "text-brand-600"}`} strokeWidth={1.75} />
              <div>
                <h3 id={`sap-group-${g.id}`} className={`text-base font-semibold tracking-tight ${dark ? "!text-white" : ""}`}>
                  {g.title}
                </h3>
                <p className={`mt-1 text-sm leading-relaxed ${dark ? "text-slate-400" : "text-muted"}`}>{g.text}</p>
                <p className={`mt-3 text-xs font-semibold ${dark ? "text-slate-500" : "text-muted"}`}>
                  {g.roles.length} {g.roles.length === 1 ? "area" : "areas"}
                </p>
              </div>
            </header>
            <ul className={`-mb-px -mr-px grid grid-cols-2 sm:grid-cols-3 lg:col-span-8 ${g.roles.length > 3 ? "xl:grid-cols-4" : ""}`}>
              {g.roles.map((a) => (
                <li
                  key={a.code}
                  className={`group/area relative flex min-h-[6.25rem] ${g.roles.length === 1 ? "col-span-full" : ""} flex-col justify-center border-b border-r px-5 py-4 transition-colors duration-300 ${border} ${
                    dark ? "hover:bg-white/[0.04]" : "hover:bg-brand-50/50"
                  }`}
                >
                  <span className={`font-display text-lg font-semibold tracking-tight md:text-xl ${dark ? "text-white" : "text-ink"}`}>
                    {sapLabel(a.code) !== a.code && <span className={`mr-1 text-[0.7em] font-semibold ${dark ? "text-slate-500" : "text-muted"}`}>SAP</span>}
                    {a.code}
                  </span>
                  <span className={`mt-1 text-[0.8rem] leading-snug ${dark ? "text-slate-400" : "text-muted"}`}>{a.name}</span>
                  <span
                    aria-hidden
                    className={`absolute bottom-0 left-5 h-[2px] w-0 transition-[width] duration-300 group-hover/area:w-8 ${dark ? "bg-sky-brand" : "bg-brand-500"}`}
                  />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
