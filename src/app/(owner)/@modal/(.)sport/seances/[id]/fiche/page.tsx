import { notFound } from "next/navigation";
import { RouteDialog } from "@/components/route-dialog";
import { WorkoutSheet } from "@/components/sport/workout-sheet";
import { loadWorkoutSheet } from "@/domains/sport/workout-sheet";
import { baseMapStatus } from "@/domains/travel/map-files";
import { mapDirectory } from "@/lib/env";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

/** La fiche d'une séance ouverte en fenêtre par-dessus la liste d'où l'on vient (refonte du 30/12/2026). */
export default async function WorkoutSheetModal({ params }: { params: Promise<{ id: string }> }) {
  await requireOwnerPage();
  const [data, baseMap] = await Promise.all([loadWorkoutSheet(getPool(), getKeyring(), (await params).id), baseMapStatus(mapDirectory())]);
  if (!data) notFound();
  return (
    <RouteDialog labelledBy="fiche-seance-fenetre">
      <WorkoutSheet data={data} titleId="fiche-seance-fenetre" mapInstalled={baseMap.installed} />
    </RouteDialog>
  );
}
