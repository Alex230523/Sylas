import { LinkButton } from "@/components/hud";
import { notFound } from "next/navigation";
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
        <LinkButton href="/sport/plan" icon="back">
          Plan de la semaine
        </LinkButton>
      </p>
      <section className="panel">
        <PlannedSheet data={data} titleId="seance-prevue" inWindow={false} />
      </section>
    </div>
  );
}
