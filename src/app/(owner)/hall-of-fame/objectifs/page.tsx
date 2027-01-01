import type { CSSProperties } from "react";
import { formatDay } from "@/components/format";
import { AddMenu } from "@/components/add-menu";
import { Empty, Panel } from "@/components/hud";
import { LifeGoalActions, LifeGoalForm } from "@/components/memory/hall-forms";
import { localDate } from "@/lib/time";
import { LIFE_GOAL_LABELS, LIFE_GOAL_METRICS, PACE_LABELS, TICKET_CATEGORIES, TICKET_LABELS } from "@/domains/halloffame/format";
import { listLifeGoals } from "@/domains/halloffame/goals";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Objectifs de l'année" };

const STATUS = { active: "En cours", achieved: "Atteint", abandoned: "Abandonné" } as const;

/**
 * Objectifs de l'année (lot 6) : la progression se calcule depuis les
 * voyages, les billets, le sport, les trophées et la bucket list. Atteint,
 * un objectif devient un trophée.
 */
export default async function LifeGoalsPage({ searchParams }: { searchParams: Promise<{ annee?: string }> }) {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const current = Number(today.slice(0, 4));
  const requested = Number((await searchParams).annee);
  const year = Number.isInteger(requested) && requested >= 2000 && requested <= 2100 ? requested : current;
  const goals = await listLifeGoals(pool, { year }, today);

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Objectifs {year}</h1>
          <p className="page-intro">Fixe-toi quelques caps pour l&apos;année : SYLAS compte tout seul où tu en es.</p>
        </div>
        <AddMenu
          entries={[
            {
              id: "ajouter",
              label: "Nouvel objectif",
              title: "Nouvel objectif",
              wide: true,
              content: (
                <LifeGoalForm
                  year={year}
                  metrics={LIFE_GOAL_METRICS.map((id) => ({ id, label: LIFE_GOAL_LABELS[id].label }))}
                  categories={TICKET_CATEGORIES.map((id) => ({ id, label: TICKET_LABELS[id].one }))}
                />
              ),
            },
          ]}
        />
      </div>
      <nav className="cluster" aria-label="Années">
        {[current - 1, current, current + 1].map((y) => (
          <a key={y} className="btn small" href={`/hall-of-fame/objectifs?annee=${y}`} aria-current={y === year ? "page" : undefined}>
            {y}
          </a>
        ))}
      </nav>
      <div className="g">
        <Panel id="liste" title="Objectifs" aside={<b>{goals.length}</b>} span={12}>
          {goals.length === 0 ? (
            <Empty>Aucun objectif pour {year}.</Empty>
          ) : (
            <ul className="list" style={{ gap: 16 }}>
              {goals.map((g) => (
                <li key={g.id} className="stack" style={{ gap: 6 }}>
                  <div className="row" style={{ flexWrap: "wrap" }}>
                    <span>
                      <strong>{g.title}</strong>
                      <span className="tiny soft">
                        {" "}
                        · {LIFE_GOAL_LABELS[g.metric].label}
                        {g.ticketCategory ? ` (${TICKET_LABELS[g.ticketCategory].many})` : ""}
                      </span>
                    </span>
                    <span className="mono tiny" data-tone={g.pace === "behind" ? "warning" : undefined}>
                      {g.status === "active" ? PACE_LABELS[g.pace] : STATUS[g.status]}
                      {g.achievedOn ? ` · ${formatDay(g.achievedOn)}` : ""}
                    </span>
                  </div>
                  <div
                    className="bar"
                    role="img"
                    aria-label={`${g.value.toLocaleString("fr-BE")} sur ${g.target.toLocaleString("fr-BE")} : ${g.percent} %`}
                  >
                    <span style={{ "--value": `${g.percent}%` } as CSSProperties} />
                  </div>
                  <p className="tiny soft" style={{ margin: 0 }}>
                    {g.value.toLocaleString("fr-BE")} sur {g.target.toLocaleString("fr-BE")} {LIFE_GOAL_LABELS[g.metric].unit} · {g.percent}{" "}
                    %
                  </p>
                  <LifeGoalActions id={g.id} title={g.title} status={g.status} manual={g.metric === "manual"} manualValue={g.manualValue} />
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
