"use client";

import Link from "@/components/link";
import { Fragment, useEffect, useState, type CSSProperties } from "react";
import { feedState, simultaneous, type FeedAction, type FeedEntry } from "@/lib/today-feed";
import { spokenTime } from "@/lib/today";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { openFiche } from "./fiche-dialog";

export type { FeedEntry } from "@/lib/today-feed";

/**
 * Le fil de la journée (plan unique 10) : rendez-vous, tâches à heure fixe,
 * prises, colis attendus, séance du jour et mails à échéance, dans l'ordre de
 * l'heure. Chaque ligne aligne l'heure, un point à la couleur de sa casquette
 * (plein pour un rendez-vous, creux pour une tâche), l'intitulé et sa seconde
 * ligne, puis le badge et l'action directe à droite. L'action (Fait, C'est
 * pris, Rejoindre, Suivre…) est un bouton à côté de la ligne, jamais dedans :
 * cliquer « Fait » n'ouvre pas la fiche. Le reste de la ligne ouvre la fenêtre
 * de détail (plan unique 18 : `FicheHost`, par l'adresse `?fiche=`).
 *
 * L'heure avance dans le navigateur (chaque demi-minute) : filet bleu
 * « Maintenant », ligne imminente sur fond lavande, lignes passées grisées ;
 * les lignes réalisées sont barrées.
 */
export function DayFeed({ entries, empty, renderedAt }: { entries: FeedEntry[]; empty: string; renderedAt?: string }) {
  const [now, setNow] = useState(() => (renderedAt ? new Date(renderedAt) : new Date()));
  const rowAction = useAction();
  useEffect(() => {
    const first = window.setTimeout(() => setNow(new Date()), 0);
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, []);
  if (entries.length === 0) return <p className="empty">{empty}</p>;
  const state = feedState(entries, now);
  const together = simultaneous(entries);
  const nowLine = (
    <li className="feed-now" aria-label={`Maintenant, ${spokenTime(now)}`}>
      <span className="feed-time mono">{spokenTime(now)}</span>
      <span className="feed-now-label">Maintenant</span>
    </li>
  );

  const act = (action: FeedAction) => {
    if (action.kind === "task-done") {
      void rowAction.run(() => api(`/api/tasks/${action.taskId}`, { method: "PATCH", body: { status: "done" } }), "Tâche faite.");
    } else if (action.kind === "slot-taken") {
      void rowAction.run(() => api("/api/medical/slots", { body: { date: action.date, time: action.time } }), "Prises notées.");
    }
  };

  return (
    <>
      <ol className="feed">
        {entries.map((e, i) => {
          const tag = e.cancelled ? "Annulé" : (e.tag ?? (together.has(e.key) ? "En même temps" : undefined));
          const passed = state.past.has(e.key) && !e.done;
          return (
            <Fragment key={e.key}>
              {i === state.nowIndex && nowLine}
              <li
                data-hat={e.hat}
                data-kind={e.kind}
                data-past={passed || undefined}
                data-done={e.done || e.cancelled || undefined}
                data-imminent={state.imminent === e.key || undefined}
                style={e.color ? ({ "--chip": e.color } as CSSProperties) : undefined}
              >
                <button type="button" className="feed-row" aria-haspopup="dialog" onClick={() => openFiche(e.fiche)}>
                  <span className="feed-time mono">{e.time}</span>
                  <span className="feed-dot" aria-hidden="true" />
                  <span className="feed-text">
                    <span className="feed-title">
                      {e.done || e.cancelled ? <s>{e.title}</s> : e.title}
                      {e.done && <span className="sr"> (fait)</span>}
                    </span>
                    {e.meta && <span className="tiny soft">{e.meta}</span>}
                    {e.habit && (
                      <span className="tiny soft">
                        {e.habit.suggested ? "Habitude suggérée" : "Habitude"} : {e.habit.name}
                        {e.habit.done ? " · faite ✓" : ""}
                      </span>
                    )}
                  </span>
                  {tag && (
                    <span className="feed-tag" data-tag={tag}>
                      {tag}
                    </span>
                  )}
                </button>
                {e.action && !e.done && !e.cancelled && (
                  <span className="feed-actions">
                    {e.action.kind === "link" ? (
                      <Link
                        className="btn small"
                        href={e.action.href}
                        {...(e.action.external ? { target: "_blank", rel: "noreferrer noopener" } : {})}
                        aria-label={`${e.action.label} : ${e.title}`}
                      >
                        {e.action.label}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        className="btn small"
                        data-tone="ok"
                        disabled={rowAction.busy}
                        aria-label={`${e.action.label} : ${e.title}`}
                        onClick={() => act(e.action!)}
                      >
                        {e.action.label}
                      </button>
                    )}
                  </span>
                )}
              </li>
            </Fragment>
          );
        })}
        {state.nowIndex === entries.length && nowLine}
      </ol>
      <Feedback error={rowAction.error} notice={rowAction.notice} code={rowAction.errorCode} />
    </>
  );
}
