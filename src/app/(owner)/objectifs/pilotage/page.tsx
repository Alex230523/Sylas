import type { CSSProperties } from "react";
import Link from "@/components/link";
import { formatDay } from "@/components/format";
import { Empty, Panel } from "@/components/hud";
import { paceText } from "@/components/objectives/cards";
import { NextActionAdd, ReviewForm } from "@/components/objectives/pilotage-forms";
import { AREAS } from "@/domains/objectives/format";
import { loadPilotage, PACE_GROUP_IDS, PACE_GROUPS } from "@/domains/objectives/pilotage";
import { localDate } from "@/lib/time";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Pilotage des objectifs" };
export const dynamic = "force-dynamic";

const MONTH = new Intl.DateTimeFormat("fr-BE", { month: "long", year: "numeric", timeZone: "UTC" });
const monthLabel = (month: string) => MONTH.format(new Date(`${month}T00:00:00Z`));

/**
 * Pilotage (ADR 0078) : tous les objectifs en cours rangés par rythme, la
 * prochaine action de chacun (une tâche reliée), et le bilan du mois.
 */
export default async function PilotagePage() {
  await requireOwnerPage();
  const today = localDate();
  const view = await loadPilotage(getPool(), today);
  const total = PACE_GROUP_IDS.reduce((n, g) => n + view.groups[g].length, 0);
  const currentReview = view.reviews.find((r) => r.month === view.currentMonth) ?? null;
  const previousReview = view.reviews.find((r) => r.month === view.previousMonth) ?? null;

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Pilotage</h1>
        <p className="page-intro">Ce qui prend du retard, la prochaine action de chaque objectif, et le bilan du mois.</p>
      </div>
      <div className="g">
        <Panel id="rythme" title="Où j'en suis" aside={<b>{total}</b>} span={12}>
          {total === 0 ? (
            <Empty>
              Aucun objectif en cours. Ils se créent dans <Link href="/objectifs/perso">Perso</Link>,{" "}
              <Link href="/sport#objectifs">Sport</Link>, <Link href="/objectifs/carriere">Carrière</Link> et{" "}
              <Link href="/objectifs/finance">Finance</Link>.
            </Empty>
          ) : (
            <>
              <p className="tiny soft" style={{ marginTop: 0 }}>
                {view.withoutNext === 0
                  ? "Chaque objectif a sa prochaine action."
                  : `${view.withoutNext} objectif${view.withoutNext > 1 ? "s" : ""} sans prochaine action.`}
              </p>
              {PACE_GROUP_IDS.filter((g) => view.groups[g].length > 0).map((group) => (
                <section key={group} aria-label={PACE_GROUPS[group]} className="stack" style={{ gap: 8 }} id={`groupe-${group}`}>
                  <h3 className="plan-side-sub">
                    {PACE_GROUPS[group]} · {view.groups[group].length}
                  </h3>
                  <ul className="list" style={{ gap: 16 }}>
                    {view.groups[group].map((card) => {
                      const next = view.next.get(card.id);
                      return (
                        <li key={card.id} className="stack" style={{ gap: 6 }} data-objective={card.id}>
                          <div className="row" style={{ flexWrap: "wrap" }}>
                            <span>
                              <Link href={card.href}>{card.title}</Link>
                              <span className="tiny soft">
                                {" "}
                                · {AREAS[card.area]}
                                {card.origin !== AREAS[card.area] ? ` · ${card.origin}` : ""}
                              </span>
                            </span>
                            <span className="mono tiny" data-tone={group === "watch" ? "warning" : undefined}>
                              {paceText(card)}
                            </span>
                          </div>
                          {card.percent !== null && (
                            <div className="bar" role="img" aria-label={`${card.title} : ${card.percent} %`}>
                              <span style={{ "--value": `${Math.min(100, card.percent)}%` } as CSSProperties} />
                            </div>
                          )}
                          <p className="tiny soft" style={{ margin: 0 }}>
                            {card.detail}
                            {card.endsOn ? ` · échéance le ${formatDay(card.endsOn)}` : ""}
                          </p>
                          {next ? (
                            <p style={{ margin: 0 }}>
                              <span className="tiny soft">Prochaine action : </span>
                              <Link href={`/taches/${next.taskId}`}>{next.title}</Link>
                              {next.dueOn && <span className="tiny soft"> · pour le {formatDay(next.dueOn)}</span>}
                            </p>
                          ) : (
                            <NextActionAdd objectiveId={card.id} title={card.title} />
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </>
          )}
        </Panel>
        <Panel
          id="bilan"
          title={`Bilan de ${monthLabel(view.currentMonth)}`}
          aside={<span className="tiny">{view.currentDone ? "noté" : "à faire"}</span>}
          span={6}
        >
          <p className="tiny soft" style={{ marginTop: 0 }}>
            Le bilan garde ton texte et la photo du jour : {view.summary.active} en cours, {view.summary.ahead} en avance,{" "}
            {view.summary.behind + view.summary.late} en retard, {view.summary.achieved} atteint{view.summary.achieved > 1 ? "s" : ""}.
          </p>
          <ReviewForm month={view.currentMonth} label={monthLabel(view.currentMonth)} note={currentReview?.note ?? null} />
          {!view.previousDone && (
            <details>
              <summary style={{ padding: "12px 0", cursor: "pointer" }}>
                Le bilan de {monthLabel(view.previousMonth)} n&apos;a pas été noté
              </summary>
              <ReviewForm month={view.previousMonth} label={monthLabel(view.previousMonth)} note={previousReview?.note ?? null} />
            </details>
          )}
        </Panel>
        <Panel id="bilans" title="Bilans passés" aside={<b>{view.reviews.length}</b>} span={6}>
          {view.reviews.length === 0 ? (
            <Empty>Aucun bilan pour l&apos;instant.</Empty>
          ) : (
            <ul className="list" style={{ gap: 14 }}>
              {view.reviews.map((review) => (
                <li key={review.month} className="stack" style={{ gap: 4 }}>
                  <div className="row" style={{ flexWrap: "wrap" }}>
                    <strong>{monthLabel(review.month)}</strong>
                    <span className="mono tiny">noté le {formatDay(review.reviewedOn)}</span>
                  </div>
                  <p className="tiny soft" style={{ margin: 0 }}>
                    {review.active} en cours · {review.ahead} en avance · {review.onTrack} dans les temps · {review.behind + review.late} en
                    retard · {review.achieved} atteint{review.achieved > 1 ? "s" : ""}
                  </p>
                  {review.note && <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{review.note}</p>}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
