import { GlobeVisual } from "./GlobeVisual";
import { getSiteRoles } from "@/lib/data/site-roles";
import { sphereLabels } from "@/lib/site-roles";

/** Homepage hero visual: the rotating globe, labelled with the roles ticked for it in the admin panel (Website roles). */
export async function HeroVisual() {
  const roles = await getSiteRoles();
  return <GlobeVisual items={sphereLabels(roles)} className="max-w-[36rem]" />;
}
