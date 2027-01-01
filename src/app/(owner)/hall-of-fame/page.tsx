import Link from "@/components/link";
import type { CSSProperties } from "react";
import { formatDay } from "@/components/format";
import { AddMenu } from "@/components/add-menu";
import { Empty, Panel, LinkButton } from "@/components/hud";
import { TrophyForm, TrophyRemove } from "@/components/memory/hall-forms";
import { localDate } from "@/lib/time";
import { LIFE_GOAL_LABELS, monthLabel, PACE_LABELS, TROPHY_CATEGORIES, TROPHY_LABELS } from "@/domains/halloffame/format";
import { listLifeGoals } from "@/domains/halloffame/goals";
import { getMonthlyIdea } from "@/domains/halloffame/ideas";
import { yearStats } from "@/domains/halloffame/recap";
import { listTrophies, trophySourceHref, type Trophy } from "@/domains/halloffame/trophies";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { TargetMark } from "@/components/target-mark";

export const metadata = { title: "Hall of Fame" };

/**
 * Hall of Fame (lot 6, ADR 0031) : le mur des trophées, l'année en cours en
 * chiffres, les objectifs de l'année et l'idée du mois.
 */
export default async function HallOfFamePage() {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const year = Number(today.slice(0, 4));
  const [trophies, stats, goals, idea] = await Promise.all([
    listTrophies(pool, {}),
    yearStats(pool, year, today),
    listLifeGoals(pool, { year }, today),
    getMonthlyIdea(pool, today.slice(0, 7)),
  ]);
  const byYear = new Map<number, Trophy[]>();
  for (const trophy of trophies) {
    const y = Number(trophy.earnedOn.slice(0, 4));
    byYear.set(y, [...(byYear.get(y) ?? []), trophy]);
  }
  const tickets = Object.values(stats.tickets).reduce((sum, n) => sum + (n ?? 0), 0);

  return (
    <div className="stack">
      <TargetMark />
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Hall of Fame</h1>
          <p className="page-intro">
            La mémoire de tes réussites : records, médailles, nouveaux pays, lignes de la bucket list et objectifs atteints s&apos;ajoutent
            seuls ; ajoute les tiens.
          </p>
        </div>
        <AddMenu
          entries={[
            {
              id: "ajouter",
              label: "Ajouter un trophée",
              title: "Ajouter un trophée",
              wide: true,
              content: <TrophyForm categories={TROPHY_CATEGORIES.map((id) => ({ id, label: TROPHY_LABELS[id] }))} today={today} />,
            },
          ]}
        />
      </div>
      <div className="g">
        <Panel id="annee" title={`Année ${year}`} aside={<Link href="/hall-of-fame/recap">Récap</Link>} span={4}>
          <ul className="list" style={{ gap: 6 }}>
            <li className="row">
              <span>Pays</span>
              <span className="mono">{stats.countries.length}</span>
            </li>
            <li className="row">
              <span>Voyages</span>
              <span className="mono">{stats.trips}</span>
            </li>
            <li className="row">
              <span>Billets</span>
              <span className="mono">{tickets}</span>
            </li>
            <li className="row">
              <span>Séances de sport</span>
              <span className="mono">{stats.sportSessions}</span>
            </li>
            <li className="row">
              <span>Trophées</span>
              <span className="mono">{stats.trophies}</span>
            </li>
          </ul>
        </Panel>
        <Panel id="objectifs" title={`Objectifs ${year}`} aside={<Link href="/hall-of-fame/objectifs">Tout voir</Link>} span={4}>
          {goals.length === 0 ? (
            <Empty>
              Aucun objectif pour {year}. <Link href="/hall-of-fame/objectifs">Fixe-toi un cap</Link> : pays, concerts, séances…
            </Empty>
          ) : (
            <ul className="list" style={{ gap: 10 }}>
              {goals.slice(0, 5).map((g) => (
                <li key={g.id} className="stack" style={{ gap: 4 }}>
                  <div className="row">
                    <span>{g.title}</span>
                    <span className="mono tiny">
                      {g.value.toLocaleString("fr-BE")}/{g.target.toLocaleString("fr-BE")} {LIFE_GOAL_LABELS[g.metric].unit}
                    </span>
                  </div>
                  <div className="bar" role="img" aria-label={`${g.percent} % · ${PACE_LABELS[g.pace]}`}>
                    <span style={{ "--value": `${g.percent}%` } as CSSProperties} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel id="idee" title="Idée du mois" aside={<b>{monthLabel(today.slice(0, 7))}</b>} span={4}>
          {idea ? (
            <div className="stack" style={{ gap: 6 }}>
              <p>
                <strong>{idea.title}</strong>
                {idea.done ? " ✓" : ""}
              </p>
              {idea.reason && <p className="tiny soft">{idea.reason}</p>}
              <p>
                <LinkButton href="/hall-of-fame/bucket-list">Bucket list</LinkButton>
              </p>
            </div>
          ) : (
            <Empty>
              L&apos;idée du mois arrive le 1er, choisie dans ta <Link href="/hall-of-fame/bucket-list">bucket list</Link>.
            </Empty>
          )}
        </Panel>

        <Panel id="trophees" title="Trophées" aside={<b>{trophies.length}</b>} span={12}>
          {trophies.length === 0 ? (
            <Empty>Pas encore de trophée : le premier record, la première médaille ou le premier nouveau pays en apporteront.</Empty>
          ) : (
            <div className="stack">
              {[...byYear.entries()].map(([y, list]) => (
                <section key={y} className="stack" aria-labelledby={`annee-${y}`} style={{ gap: 8 }}>
                  <h3 id={`annee-${y}`} className="mono tiny muted" style={{ margin: 0 }}>
                    {y} · {list.length} trophée{list.length > 1 ? "s" : ""}
                  </h3>
                  <ul className="trophies">
                    {list.map((t) => (
                      <li key={t.id} id={`trophee-${t.id}`}>
                        <span className="trophy-mark">
                          ◆ {TROPHY_LABELS[t.category]}
                          {t.automatic ? "" : " · à toi"}
                        </span>
                        <strong>{t.title}</strong>
                        <span className="tiny soft">
                          {formatDay(t.earnedOn)}
                          {t.description ? ` · ${t.description}` : ""}
                        </span>
                        {trophySourceHref(t) && (
                          <Link className="tiny" href={trophySourceHref(t)!}>
                            Voir dans Sport<span className="sr"> : {t.title}</span>
                          </Link>
                        )}
                        <TrophyRemove id={t.id} title={t.title} />
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
