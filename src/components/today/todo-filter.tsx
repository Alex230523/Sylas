"use client";

import { useState, type ReactNode } from "react";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { useLeavingRow } from "../use-leaving-row";
import styles from "./todo.module.css";

export type TodoGroup = "mails" | "messages" | "relances" | "relations";

/** Les filtres de « À traiter » : masquer un groupe déjà affiché, sans rien relire ni marquer lu. */
export function TodoFilter({ groups }: { groups: { id: TodoGroup; label: string; count: number; content: ReactNode }[] }) {
  const [shown, setShown] = useState<TodoGroup | null>(null);
  const total = groups.reduce((n, g) => n + g.count, 0);
  return (
    <>
      <div className={styles.filters} role="group" aria-label="Filtrer « À traiter »">
        <button type="button" className={styles.filter} aria-pressed={shown === null} onClick={() => setShown(null)}>
          Tout <b>{total}</b>
        </button>
        {groups.map((g) => (
          <button
            key={g.id}
            type="button"
            className={styles.filter}
            aria-pressed={shown === g.id}
            onClick={() => setShown(shown === g.id ? null : g.id)}
          >
            <span className={styles.dot} data-group={g.id} aria-hidden="true" />
            {g.label} <b>{g.count}</b>
          </button>
        ))}
      </div>
      {groups.map((g) => (
        <div key={g.id} hidden={shown !== null && shown !== g.id}>
          {g.content}
        </div>
      ))}
    </>
  );
}

/** « Traité » : le mail quitte la liste (dans SYLAS seulement) ; il n'est ni lu, ni déplacé, ni répondu. */
export function HandledButton({ id, subject }: { id: string; subject: string }) {
  const { busy, error, run } = useAction();
  const leave = useLeavingRow(busy);
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        aria-label={`Traité : ${subject}`}
        onClick={(event) => {
          leave(event.currentTarget);
          void run(() => api(`/api/mails/${id}`, { method: "PATCH", body: { handled: true } }));
        }}
      >
        Traité
      </button>
      <Feedback error={error} />
    </>
  );
}

/**
 * « Traité » sur une conversation (29/12/2026) : elle se finit, rien à répondre. Elle quitte « À traiter » au clic
 * et y revient au prochain message reçu ; rien n'est marqué lu.
 */
export function ThreadHandledButton({ id, subject }: { id: string; subject: string }) {
  const { busy, error, run } = useAction();
  const leave = useLeavingRow(busy);
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        aria-label={`Traité : ${subject}`}
        onClick={(event) => {
          leave(event.currentTarget);
          void run(() => api("/api/messages/fils/traite", { body: { threadId: id } }));
        }}
      >
        Traité
      </button>
      <Feedback error={error} />
    </>
  );
}
