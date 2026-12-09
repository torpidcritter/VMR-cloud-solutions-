import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { AudiencePaths } from "@/components/sections/recruitment";
import { SapAreasGrid } from "@/components/sections/SapAreasGrid";
import { PageHero } from "@/components/sections/shared";
import { Section, SectionHeading } from "@/components/ui/Section";
import { recruitmentPositioning, recruitmentServices } from "@/content/recruitment";
import { getSiteRoles } from "@/lib/data/site-roles";
import { sphereLabels, totalSapRoles } from "@/lib/site-roles";
import { pageMetadata } from "@/lib/seo";

// The roles shown here are edited in the admin panel (Website roles); saving refreshes this page straight away.
export const revalidate = 300;

export async function generateMetadata() {
  const codes = (await getSiteRoles()).groups.flatMap((g) => g.roles.map((r) => r.code));
  const list = codes.length > 1 ? `${codes.slice(0, -1).join(", ")} and ${codes[codes.length - 1]}` : codes.join("");
  return pageMetadata({
    title: "SAP Expertise – SAP Areas We Recruit For",
    description: `SAP ${list}: the SAP areas VMR Cloud recruits for.`.slice(0, 300),
    path: "/sap-expertise",
  });
}

const permanent = recruitmentServices.find((s) => s.icon === "permanent")!;
const project = recruitmentServices.find((s) => s.icon === "project")!;

export default async function SapExpertisePage() {
  const roles = await getSiteRoles();
  const totalAreas = totalSapRoles(roles);
  const groupCount = roles.groups.length;
  return (
    <>
      <PageHero
        visual={sphereLabels(roles)}
        eyebrow="SAP Expertise"
        title="SAP Areas We Recruit For."
        text={recruitmentPositioning.detail}
        crumbs={[{ label: "Home", href: "/" }, { label: "SAP Expertise" }]}
      >
        <div className="flex flex-col gap-3 sm:flex-row">
          <Link href="/contact?service=contract-sap-recruitment" className="btn btn-primary">
            Find SAP Talent <ArrowRight aria-hidden className="size-4" />
          </Link>
          <Link href="/upload-cv" className="btn btn-secondary">
            Upload Your CV
          </Link>
        </div>
      </PageHero>

      <Section labelledBy="areas-title">
        <div className="container-x">
          <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
            <SectionHeading
              id="areas-title"
              eyebrow="Coverage"
              title="Platforms, modules and technical specialisms."
              text={`${totalAreas} SAP areas across ${groupCount} group${groupCount === 1 ? "" : "s"}, from functional consultants to developers and technical specialists.`}
            />
          </div>
          <div className="mt-12">
            <SapAreasGrid groups={roles.groups} />
          </div>
        </div>
      </Section>

      <Section tone="surface" labelledBy="roles-title" id="roles">
        <div className="container-x grid gap-12 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-5">
            <SectionHeading
              id="roles-title"
              eyebrow="Roles and projects"
              title="The SAP roles we recruit for."
              text="We recruit contract and permanent SAP professionals for the roles and project types that make implementations succeed."
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:col-span-7">
            {[
              { title: "Roles", items: permanent.items },
              { title: "Project types", items: project.items },
            ].map((col, i) => (
              <div key={col.title} data-reveal style={{ ["--reveal-delay" as string]: `${i * 90}ms` }} className="card p-6 md:p-7">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">{col.title}</p>
                <ul className="mt-4 divide-y divide-line">
                  {col.items.map((item) => (
                    <li key={item} className="py-3 text-[0.95rem] font-medium text-ink first:pt-0 last:pb-0">
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </Section>

      <Section labelledBy="paths-title">
        <div className="container-x">
          <SectionHeading id="paths-title" eyebrow="Get started" title="Hiring, or looking for your next SAP role?" />
          <div className="mt-12">
            <AudiencePaths />
          </div>
        </div>
      </Section>
    </>
  );
}
