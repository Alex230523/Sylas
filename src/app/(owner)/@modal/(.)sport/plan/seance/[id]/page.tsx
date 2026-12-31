import { notFound } from "next/navigation";
import { RouteDialog } from "@/components/route-dialog";
import { PlannedSheet } from "@/components/sport/planned-sheet";
import { loadPlannedSheet } from "@/domains/sport/week-plan-store";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

/** Une séance prévue ouverte en fenêtre par-dessus le plan (refonte du 30/12/2026). */
export default async function PlannedSheetModal({ params }: { params: Promise<{ id: string }> }) {
  await requireOwnerPage();
  const { id } = await params;
  const data = /^[0-9a-f-]{36}$/i.test(id) ? await loadPlannedSheet(getPool(), id) : null;
  if (!data) notFound();
  return (
    <RouteDialog labelledBy="seance-prevue-fenetre">
      <PlannedSheet data={data} titleId="seance-prevue-fenetre" inWindow />
    </RouteDialog>
  );
}
