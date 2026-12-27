"use client";

import Link from "@/components/link";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { useLeavingRow } from "../use-leaving-row";

/**
 * Les gestes sur un message Slack qui attend Alex (lot 20) : l'ouvrir dans
 * Slack, en faire une tâche, l'ignorer. Rien n'est écrit dans Slack.
 */
export function SlackWaitingActions({
  id,
  label,
  permalink,
  taskId,
}: {
  id: string;
  label: string;
  permalink: string;
  taskId: string | null;
}) {
  const { busy, error, run } = useAction();
  const leave = useLeavingRow(busy);
  const act = (action: "tache" | "ignorer") =>
    run(() => api(`/api/slack/attentes/${encodeURIComponent(id)}?action=${action}`, { body: {} }));
  return (
    <span className="cluster" style={{ gap: 4 }}>
      <a className="btn small" href={permalink} target="_blank" rel="noreferrer noopener" aria-label={`Ouvrir dans Slack : ${label}`}>
        Slack
      </a>
      {taskId ? (
        <Link className="btn small" href={`/taches/${taskId}`} aria-label={`Tâche créée : ${label}`}>
          Tâche
        </Link>
      ) : (
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() => void act("tache")}
          aria-label={`En faire une tâche : ${label}`}
        >
          + Tâche
        </button>
      )}
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={(event) => {
          leave(event.currentTarget);
          void act("ignorer");
        }}
        aria-label={`Ignorer : ${label}`}
      >
        Ignorer
      </button>
      <Feedback error={error} />
    </span>
  );
}
