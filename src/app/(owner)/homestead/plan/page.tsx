import { PlanStudio } from "@/components/homestead/plan/studio";
import { networkFromSlug } from "@/domains/homestead/plan-format";
import { loadPlanView } from "@/domains/homestead/plan-view";
import { furnitureFronts, furnitureObjectChoices } from "@/domains/inventory/library";
import { localDate } from "@/lib/time";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Plan 3D du Homestead" };
export const dynamic = "force-dynamic";

/**
 * Plan 3D du Homestead (lot 10, ADR 0037) : le terrain, ses bâtiments et
 * pièces, ses pièces extérieures, le potager et les réseaux (eau, électricité,
 * chaleur, déchets). Tout le plan part au navigateur en une lecture ; la page
 * ne fait que le passer à l'atelier.
 */
export default async function HomesteadPlanPage({ searchParams }: { searchParams: Promise<{ vue?: string }> }) {
  await requireOwnerPage();
  const network = networkFromSlug((await searchParams).vue);
  const [view, fronts, objects] = await Promise.all([
    loadPlanView(getPool()),
    furnitureFronts(getPool(), "homestead"),
    furnitureObjectChoices(getPool()),
  ]);
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Plan 3D</h1>
        <p className="page-intro">
          Le homestead en volume : clique une partie pour ouvrir ses fenêtres, change de vue pour suivre chaque réseau.
        </p>
      </div>
      <PlanStudio view={view} today={localDate()} fronts={fronts} objects={objects} initialMode={network ?? "plan"} />
    </div>
  );
}
