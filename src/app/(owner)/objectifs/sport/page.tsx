import Link from "@/components/link";
import { Panel } from "@/components/hud";
import { ObjectiveList } from "@/components/objectives/cards";
import { byAttention } from "@/domains/objectives/format";
import { loadObjectives } from "@/domains/objectives/overview";
import { localDate } from "@/lib/time";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Objectifs de sport" };

/** Objectifs de sport, en cours et passés : ils se créent et se suivent toujours dans Sport. */
export default async function SportObjectivesPage() {
  await requireOwnerPage();
  const { cards } = await loadObjectives(getPool(), localDate());
  const sport = cards.filter((c) => c.area === "sport");
  const current = sport.filter((c) => c.status === "active").sort(byAttention);
  // Les passés : le plus récent d'abord.
  const past = sport.filter((c) => c.status !== "active").sort((a, b) => (b.endsOn ?? "").localeCompare(a.endsOn ?? ""));

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Objectifs de sport</h1>
        <p className="page-intro">Volumes à tenir et courses à préparer. Un objectif se crée et se suit dans Sport.</p>
      </div>
      <div className="g">
        <Panel id="en-cours" title="En cours" aside={<Link href="/sport#objectifs">Nouvel objectif</Link>} span={12}>
          <ObjectiveList cards={current} empty="Aucun objectif de sport en cours." />
        </Panel>
        <Panel id="passes" title="Passés" aside={<b>{past.length}</b>} span={12}>
          <ObjectiveList cards={past} empty="Aucun objectif passé." />
        </Panel>
      </div>
    </div>
  );
}
