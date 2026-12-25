"use client";

import { useEffect, useState } from "react";
import { Dialog } from "../dialog";
import { formatDateTime } from "../format";
import { api } from "../use-api";
import styles from "./media.module.css";

/** Un fil de réponses Slack (V7 MSG7, étape 16A) : le message d'origine, ses réponses, et le retour à la conversation. */
type Entry = {
  id: string;
  direction: "in" | "out";
  author: string | null;
  text: string;
  media: unknown[];
  sentAt: string;
  deleted: boolean;
};
type View = { root: Entry | null; replies: Entry[]; partial: boolean };

export function SubThread({
  threadId,
  entryId,
  title,
  onReveal,
  onClose,
}: {
  threadId: string;
  entryId: string;
  title: string;
  onReveal: (entryId: string) => void;
  onClose: () => void;
}) {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    api<View>(`/api/messages/fils/${threadId}/reponses?message=${entryId}`).then(
      (v) => live && setView(v),
      (e: Error) => live && setError(e.message || "Le fil n'a pas pu être lu."),
    );
    return () => {
      live = false;
    };
  }, [threadId, entryId]);
  const line = (e: Entry) => {
    const who = e.direction === "out" ? "Vous" : (e.author ?? title);
    return (
      <>
        <p className={e.deleted ? "muted" : styles.message}>{e.deleted ? "Message supprimé" : e.text || "Pièce jointe"}</p>
        <p className="tiny soft">
          {who} · {formatDateTime(e.sentAt)}
        </p>
        <button type="button" className={styles.reveal} onClick={() => onReveal(e.id)}>
          Voir dans la conversation
          <span className="sr">
            {" "}
            : message de {who}, {formatDateTime(e.sentAt)}
          </span>
        </button>
      </>
    );
  };
  return (
    <Dialog open onClose={onClose} title="Fil de réponses" subtitle={title}>
      <div className="thread-infos">
        <div className="thread-infos-panel" role="region" aria-label="Messages du fil" tabIndex={0}>
          {error ? (
            <p role="alert">{error}</p>
          ) : !view ? (
            <p role="status">Lecture…</p>
          ) : (
            <>
              <div className={`${styles.item} ${styles.root}`}>
                {view.root ? line(view.root) : <p className="muted">Le message d&apos;origine n&apos;a pas été relevé.</p>}
              </div>
              <ol className={`${styles.rows} ${styles.replies}`} aria-label="Réponses">
                {view.replies.map((e) => (
                  <li key={e.id} className={styles.item}>
                    {line(e)}
                  </li>
                ))}
              </ol>
              {view.partial && <p className="tiny muted">Seules les premières réponses sont montrées ici.</p>}
            </>
          )}
        </div>
        <p className="tiny soft">Slack est relié en lecture seule : pour répondre dans ce fil, ouvre Slack.</p>
      </div>
    </Dialog>
  );
}
