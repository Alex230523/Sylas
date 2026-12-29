"use client";

import { useState } from "react";
import type { CSSProperties } from "react";
import Link from "@/components/link";
import { addDays } from "@/lib/time";
import type { DayReviewTask } from "@/domains/tasks/day-review";
import { formatDay } from "../format";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

type Outcome = { kind: "done" } | { kind: "moved"; date: string } | { kind: "carnet" };

/**
 * Point de fin de journée (29/12/2026, demande d'Alex) : pour chaque tâche prévue aujourd'hui, « Faite » la coche ;
 * « Demain », « Autre jour » ou « Au carnet » la reporte. Le choix s'affiche au clic ; un refus du serveur le
 * retire avec son message. Rien n'est reporté tout seul : « Plus tard » replie le point jusqu'au prochain passage.
 */
export function DayReview({ tasks, today }: { tasks: DayReviewTask[]; today: string }) {
  const { busy, error, run } = useAction();
  const [chosen, setChosen] = useState<Record<string, Outcome>>({});
  const [picking, setPicking] = useState<string | null>(null);
  const [later, setLater] = useState(false);
  const tomorrow = addDays(today, 1);
  const pending = tasks.filter((t) => !t.done && !chosen[t.id]);

  const decide = async (ids: string[], outcome: Outcome) => {
    setChosen((now) => ({ ...now, ...Object.fromEntries(ids.map((id) => [id, outcome])) }));
    setPicking(null);
    const ok = await run(() =>
      Promise.all(
        ids.map((id) =>
          outcome.kind === "done"
            ? api(`/api/tasks/${id}`, { method: "PATCH", body: { status: "done" } })
            : outcome.kind === "carnet"
              ? api(`/api/tasks/${id}/plan`, { method: "DELETE" })
              : api(`/api/tasks/${id}/jour`, { body: { date: outcome.date } }),
        ),
      ),
    );
    // Refus : les tâches reviennent à confirmer (la page relue dit ce qui a quand même été écrit).
    if (!ok) setChosen((now) => Object.fromEntries(Object.entries(now).filter(([id]) => !ids.includes(id))));
  };

  if (later) return null;
  const done = tasks.filter((t) => t.done).length;
  return (
    <section className="panel s12 day-review" id="fin-de-journee" aria-labelledby="t-fin-de-journee">
      <h2 id="t-fin-de-journee" className="lbl">
        <span>
          Ta journée : {tasks.length} tâche{tasks.length > 1 ? "s" : ""} prévue{tasks.length > 1 ? "s" : ""}
        </span>
        <span className="tiny muted">
          {done > 0 ? `${done} déjà cochée${done > 1 ? "s" : ""}, ` : ""}
          {pending.length} à confirmer
        </span>
      </h2>
      <Feedback error={error} />
      <ul className="list day-review-list">
        {tasks.map((task) => {
          const outcome: Outcome | undefined = task.done ? { kind: "done" } : chosen[task.id];
          return (
            <li key={task.id} className="day-review-row" data-settled={outcome ? "" : undefined}>
              <div className="day-review-what">
                <Link href={`/taches/${task.id}`} data-done={outcome?.kind === "done" || undefined}>
                  {task.title}
                </Link>
                {task.contextLabel && (
                  <span
                    className="chip"
                    data-color={task.contextColor ? "" : undefined}
                    style={{ "--chip": task.contextColor ?? undefined } as CSSProperties}
                  >
                    {task.contextLabel}
                  </span>
                )}
              </div>
              {outcome ? (
                <span className="pill" data-tone={outcome.kind === "done" ? "ok" : undefined}>
                  {outcome.kind === "done"
                    ? "Faite"
                    : outcome.kind === "carnet"
                      ? "Remise au carnet"
                      : outcome.date === tomorrow
                        ? "Reportée à demain"
                        : `Reportée au ${formatDay(outcome.date)}`}
                </span>
              ) : (
                <div className="cluster day-review-actions">
                  <button
                    type="button"
                    className="btn small primary"
                    disabled={busy}
                    onClick={() => void decide([task.id], { kind: "done" })}
                  >
                    Faite<span className="sr"> : {task.title}</span>
                  </button>
                  <button
                    type="button"
                    className="btn small"
                    disabled={busy}
                    onClick={() => void decide([task.id], { kind: "moved", date: tomorrow })}
                  >
                    Demain<span className="sr"> : {task.title}</span>
                  </button>
                  <button
                    type="button"
                    className="btn small"
                    aria-expanded={picking === task.id}
                    onClick={() => setPicking((now) => (now === task.id ? null : task.id))}
                  >
                    Autre jour<span className="sr"> : {task.title}</span>
                  </button>
                  <button type="button" className="btn small" disabled={busy} onClick={() => void decide([task.id], { kind: "carnet" })}>
                    Au carnet<span className="sr"> : {task.title}</span>
                  </button>
                </div>
              )}
              {picking === task.id && !outcome && (
                <form
                  className="cluster day-review-pick"
                  onSubmit={submitHandler((data) => {
                    const date = String(data.get("date") ?? "");
                    if (date) void decide([task.id], { kind: "moved", date });
                  })}
                >
                  <label className="field">
                    <span>Reporter « {task.title} » au</span>
                    <input className="input" type="date" name="date" required min={tomorrow} defaultValue={addDays(today, 2)} />
                  </label>
                  <button type="submit" className="btn small primary" disabled={busy}>
                    Reporter
                  </button>
                </form>
              )}
            </li>
          );
        })}
      </ul>
      <div className="cluster">
        {pending.length > 1 && (
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() =>
              void decide(
                pending.map((t) => t.id),
                { kind: "moved", date: tomorrow },
              )
            }
          >
            Tout ce qui reste : à demain
          </button>
        )}
        <button type="button" className="btn" onClick={() => setLater(true)}>
          Plus tard
        </button>
      </div>
      <p className="tiny muted">
        Une tâche reportée garde sa durée et sa casquette. Si tu ne réponds pas, rien n&apos;est reporté tout seul. L&apos;heure du point se
        règle dans <Link href="/automatisations">Automatisations</Link> (« Point de fin de journée »).
      </p>
    </section>
  );
}
