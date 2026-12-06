import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  BriefcaseBusiness,
  Check,
  Network,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import {
  audiencePaths,
  projectPhases,
  recruitmentServices,
  type RecruitmentIcon,
} from "@/content/recruitment";

export const recruitmentIcons: Record<RecruitmentIcon, LucideIcon> = {
  contract: UsersRound,
  permanent: BriefcaseBusiness,
  project: Network,
};


/** Accent per service so the three offerings read as distinct. */
const serviceAccent = [
  { rule: "from-brand-500 to-brand-500", chip: "bg-brand-50 text-brand-600", hover: "group-hover:bg-brand-600" },
  { rule: "from-sky-brand to-sky-brand", chip: "bg-sky-soft text-[#0284b0] dark:bg-sky-brand/10 dark:text-sky-brand", hover: "group-hover:bg-[#0284b0]" },
  { rule: "from-accent-500 to-accent-500", chip: "bg-accent-500/10 text-accent-600", hover: "group-hover:bg-accent-600" },
];

/* ------------------------------------------------------------------ */
/* Three recruitment services as cards (home page)                     */
/* ------------------------------------------------------------------ */

export function RecruitmentServiceCards() {
  return (
    <ol className="grid gap-4 lg:grid-cols-3 lg:gap-5">
      {recruitmentServices.map((s, i) => {
        const Icon = recruitmentIcons[s.icon];
        const accent = serviceAccent[i % serviceAccent.length];
        return (
          <li key={s.slug} data-reveal style={{ ["--reveal-delay" as string]: `${i * 80}ms` }} className="group card card-hover relative flex flex-col overflow-hidden">
            <span aria-hidden className={`h-[2px] w-full bg-gradient-to-r ${accent.rule}`} />
            <div className="flex flex-1 flex-col p-6 md:p-8">
              <div className="flex items-start justify-between">
                <span className={`grid size-12 place-items-center rounded-xl transition-colors duration-300 group-hover:text-white ${accent.chip} ${accent.hover}`}>
                  <Icon aria-hidden className="size-[1.35rem]" strokeWidth={1.6} />
                </span>
                <span className="font-display text-sm font-semibold text-muted">{s.letter}</span>
              </div>
              <h3 className="t-3 mt-6">{s.title}</h3>
              <p className="mt-2.5 flex-1 text-[0.95rem] leading-relaxed text-muted">{s.summary}</p>
              <Link href={`/services#${s.slug}`} className="link-arrow mt-7 after:absolute after:inset-0">
                Learn more<span className="sr-only"> about {s.title}</span> <ArrowRight aria-hidden className="size-4" />
              </Link>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/* ------------------------------------------------------------------ */
/* Detailed service sections (services page)                           */
/* ------------------------------------------------------------------ */

export function RecruitmentServiceDetails() {
  return (
    <div className="space-y-6 md:space-y-8">
      {recruitmentServices.map((s, i) => {
        const Icon = recruitmentIcons[s.icon];
        const accent = serviceAccent[i % serviceAccent.length];
        return (
          <article
            key={s.slug}
            id={s.slug}
            aria-labelledby={`${s.slug}-title`}
            data-reveal
            className="card relative scroll-mt-[calc(var(--header-h)+1.5rem)] overflow-hidden"
          >
            <span aria-hidden className={`absolute inset-y-0 left-0 w-[3px] bg-gradient-to-b ${accent.rule}`} />
            <div className="grid gap-10 p-6 md:p-10 lg:grid-cols-12 lg:gap-12 lg:p-12">
              <div className="lg:col-span-7">
                <div className="flex items-center gap-4">
                  <span className={`grid size-12 place-items-center rounded-xl ${accent.chip}`}>
                    <Icon aria-hidden className="size-[1.35rem]" strokeWidth={1.6} />
                  </span>
                  <span className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Service {s.letter}</span>
                </div>
                <h3 id={`${s.slug}-title`} className="t-2 mt-6 !text-[clamp(1.5rem,1.2rem+1.1vw,2.1rem)]">
                  {s.title}
                </h3>
                <p className="body-copy mt-4 max-w-2xl">{s.intro}</p>
                <dl className="mt-8 grid gap-5 sm:grid-cols-3">
                  {s.highlights.map((h) => (
                    <div key={h.title} className="border-t border-line pt-4">
                      <dt className="text-sm font-semibold text-ink">{h.title}</dt>
                      <dd className="mt-1 text-sm leading-relaxed text-muted">{h.text}</dd>
                    </div>
                  ))}
                </dl>
                {s.icon === "project" && (
                  <div className="mt-8">
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Staffing across every project phase</p>
                    <ol className="mt-3 flex flex-wrap items-center gap-2">
                      {projectPhases.map((p, n) => (
                        <li key={p} className="flex items-center gap-2">
                          <span className="rounded-md border border-line bg-surface px-3 py-1.5 text-sm font-medium text-ink-soft">{p}</span>
                          {n < projectPhases.length - 1 && <ArrowRight aria-hidden className="size-3.5 text-line-strong" />}
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
                <Link href={s.cta.href} className="btn btn-primary mt-9">
                  {s.cta.label} <ArrowRight aria-hidden className="size-4" />
                </Link>
              </div>
              <div className="lg:col-span-5">
                <div className="h-full rounded-xl border border-line bg-surface p-6 md:p-7">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">{s.listTitle}</p>
                  <ul className="mt-5 divide-y divide-line">
                    {s.items.map((item) => (
                      <li key={item} className="flex items-center gap-3 py-3 text-[0.95rem] font-medium text-ink first:pt-0 last:pb-0">
                        <Check aria-hidden className="size-4 shrink-0 text-brand-600" />
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Employer and candidate paths                                        */
/* ------------------------------------------------------------------ */

export function AudiencePaths() {
  const panels = [
    { key: "employers", data: audiencePaths.employers, dark: true },
    { key: "candidates", data: audiencePaths.candidates, dark: false },
  ] as const;
  return (
    <div className="grid gap-4 lg:grid-cols-2 lg:gap-5">
      {panels.map(({ key, data, dark }, i) => (
        <section
          key={key}
          aria-labelledby={`path-${key}`}
          data-reveal
          style={{ ["--reveal-delay" as string]: `${i * 100}ms` }}
          className={`relative overflow-hidden rounded-2xl p-7 md:p-10 ${dark ? "on-dark bg-navy-900 text-white" : "border border-line bg-card"}`}
        >
          {dark && <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full bg-brand-500/25 blur-3xl" />}
          <div className="relative">
            <p className="eyebrow">{data.eyebrow}</p>
            <h3 id={`path-${key}`} className={`t-2 mt-4 !text-[clamp(1.5rem,1.2rem+1vw,2rem)] ${dark ? "!text-white" : ""}`}>
              {data.title}
            </h3>
            <p className={`mt-3 max-w-md leading-relaxed ${dark ? "text-slate-300" : "text-muted"}`}>{data.text}</p>
            <ul className={`mt-8 divide-y ${dark ? "divide-white/10 border-y border-white/10" : "divide-line border-y border-line"}`}>
              {data.links.map((l) => (
                <li key={l.label}>
                  <Link href={l.href} className="group flex items-center justify-between gap-4 py-4">
                    <span>
                      <span className={`block font-semibold ${dark ? "text-white" : "text-ink group-hover:text-brand-700"}`}>{l.label}</span>
                      <span className={`block text-sm ${dark ? "text-slate-400" : "text-muted"}`}>{l.text}</span>
                    </span>
                    <ArrowUpRight
                      aria-hidden
                      className={`size-5 shrink-0 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 ${dark ? "text-sky-brand" : "text-brand-600"}`}
                    />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>
      ))}
    </div>
  );
}
