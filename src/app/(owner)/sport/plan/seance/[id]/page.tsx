import { notFound } from "next/navigation";
import Link from "@/components/link";
import { PlannedSheet } from "@/components/sport/planned-sheet";
import { loadPlannedSheet } from "@/domains/sport/week-plan-store";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Sport — séance prévue" };

/** Une séance prévue, en page : la même fiche que la fenêtre ouverte depuis le plan (adresse ouverte directement). */
export default async function PlannedSheetPage({ params }: { params: Promise<{ id: string }> }) {
  await requireOwnerPage();
  const { id } = await params;
  const data = /^[0-9a-f-]{36}$/i.test(id) ? await loadPlannedSheet(getPool(), id) : null;
  if (!data) notFound();
  return (
    <div className="stack">
      <p className="tiny">
        <Link className="lnk" href="/sport/plan">
          ← Plan de la semaine
        </Link>
      </p>
      <section className="panel">
        <PlannedSheet data={data} titleId="seance-prevue" inWindow={false} />
      </section>
    </div>
  );
}
