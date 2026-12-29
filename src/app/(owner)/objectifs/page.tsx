import Link from "@/components/link";
import { Panel } from "@/components/hud";
import { ObjectiveList } from "@/components/objectives/cards";
import { summarize } from "@/domains/objectives/format";
import { loadObjectives } from "@/domains/objectives/overview";
import { localDate } from "@/lib/time";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Objectifs" };

/**
 * Objectifs, aperçu (ADR 0074) : tous les objectifs en cours sur une page,
 * d'où qu'ils viennent, ceux qui prennent du retard d'abord. Chaque objectif
 * se pilote toujours dans sa page d'origine.
 */
export default async function ObjectivesPage() {
  await requireOwnerPage();
  const today = localDate();
  const year = Number(today.slice(0, 4));
  const { cards, reading } = await loadObjectives(getPool(), today);
  const active = cards.filter((c) => c.status === "active");
  const summary = summarize(cards);
  const watch = active.filter((c) => c.pace === "behind" || c.pace === "late");
  const readThisYear = reading.years.find((y) => y.year === year)?.books.length ?? 0;

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Objectifs</h1>
        <p className="page-intro">Tous tes objectifs au même endroit : ce qui avance, ce qui prend du retard, ce qui est atteint.</p>
      </div>
      <div className="g">
        <Panel id="resume" title="Résumé" span={4}>
          <ul className="list" style={{ gap: 6 }}>
            <li className="row">
              <span>En cours</span>
              <span className="mono">{summary.active}</span>
            </li>
            <li className="row">
              <span>En avance</span>
              <span className="mono">{summary.ahead}</span>
            </li>
            <li className="row">
              <span>Dans les temps</span>
              <span className="mono">{summary.onTrack}</span>
            </li>
            <li className="row">
              <span>En retard</span>
              <span className="mono">{summary.behind}</span>
            </li>
            <li className="row">
              <span>Échéance passée</span>
              <span className="mono">{summary.late}</span>
            </li>
            <li className="row">
              <span>Atteints</span>
              <span className="mono">{summary.achieved}</span>
            </li>
          </ul>
        </Panel>
        <Panel id="a-surveiller" title="À surveiller" aside={<b>{watch.length}</b>} span={8}>
          <ObjectiveList cards={watch} empty="Rien ne prend de retard." />
        </Panel>
        <Panel id="perso" title="Perso" aside={<Link href="/objectifs/perso">Tout voir</Link>} span={6}>
          <p className="tiny soft" style={{ marginTop: 0 }}>
            {readThisYear} {readThisYear > 1 ? "livres lus" : "livre lu"} en {year}
            {reading.reading.length > 0 ? ` · ${reading.reading.length} en cours` : ""}
          </p>
          <ObjectiveList cards={active.filter((c) => c.area === "perso")} empty="Aucun objectif perso en cours." />
        </Panel>
        <Panel id="sport" title="Sport" aside={<Link href="/objectifs/sport">Tout voir</Link>} span={6}>
          <ObjectiveList cards={active.filter((c) => c.area === "sport")} empty="Aucun objectif de sport en cours." />
        </Panel>
        <Panel id="carriere" title="Carrière" aside={<Link href="/objectifs/carriere">Tout voir</Link>} span={6}>
          <ObjectiveList cards={active.filter((c) => c.area === "carriere")} empty="Aucun objectif de carrière en cours." />
        </Panel>
        <Panel id="finance" title="Finance" aside={<Link href="/objectifs/finance">Tout voir</Link>} span={6}>
          <ObjectiveList cards={active.filter((c) => c.area === "finance")} empty="Aucun objectif de finance en cours." />
        </Panel>
      </div>
    </div>
  );
}
