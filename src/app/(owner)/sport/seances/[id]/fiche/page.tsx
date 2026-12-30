import { notFound } from "next/navigation";
import Link from "@/components/link";
import { WorkoutSheet } from "@/components/sport/workout-sheet";
import { loadWorkoutSheet } from "@/domains/sport/workout-sheet";
import { baseMapStatus } from "@/domains/travel/map-files";
import { mapDirectory } from "@/lib/env";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Sport — fiche d'une séance" };

/** La fiche d'une séance, en page : la même que la fenêtre ouverte depuis une liste (adresse ouverte directement). */
export default async function WorkoutSheetPage({ params }: { params: Promise<{ id: string }> }) {
  await requireOwnerPage();
  const [data, baseMap] = await Promise.all([loadWorkoutSheet(getPool(), getKeyring(), (await params).id), baseMapStatus(mapDirectory())]);
  if (!data) notFound();
  return (
    <div className="stack">
      <p className="tiny">
        <Link className="lnk" href="/sport/seances">
          ← Journal des séances
        </Link>
      </p>
      <section className="panel">
        <WorkoutSheet data={data} titleId="fiche-seance" mapInstalled={baseMap.installed} />
      </section>
    </div>
  );
}
