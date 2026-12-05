import Link from "next/link";
import { PlanStudio } from "@/components/homestead/plan/studio";
import { HomeTabs } from "@/components/notes/tabs";
import { loadPlanView } from "@/domains/homestead/plan-view";
import { furnitureFronts, furnitureObjectChoices } from "@/domains/inventory/library";
import { localDate } from "@/lib/time";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Plan 3D de chez moi" };
export const dynamic = "force-dynamic";

/**
 * « Chez moi » (lot 12, ADR 0039) : le logement d'aujourd'hui dessiné avec
 * l'atelier du Homestead — logement, pièces et meubles — pour que chaque
 * livre ait sa place réelle. Ni relief, ni réseaux, ni planification.
 */
export default async function HomePlanPage() {
  await requireOwnerPage();
  const [view, fronts, objects] = await Promise.all([
    loadPlanView(getPool(), "home"),
    furnitureFronts(getPool(), "home"),
    furnitureObjectChoices(getPool()),
  ]);
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Plan 3D de chez moi</h1>
        <p className="page-intro">
          Ton logement, ses pièces et ses meubles. Chaque meuble s&apos;ouvre sur ses étagères ; la{" "}
          <Link href="/inventaire/bibliotheque?maison=home">bibliothèque</Link> dit où est chaque livre.
        </p>
      </div>
      <HomeTabs current="/maison/plan" />
      <PlanStudio view={view} today={localDate()} fronts={fronts} objects={objects} />
    </div>
  );
}
