"use client";

import { useEffect, useState } from "react";
import type { ThreadFilter as FilterType } from "@/domains/messages/thread-filter";
import { Dialog } from "../dialog";
import { ThreadDecisions } from "../engagements/decisions";
import { formatDateTime, formatDayYear } from "../format";
import { api } from "../use-api";
import styles from "./media.module.css";

/**
 * Filtrer un groupe (V7 MSG7, étape 15A). La conversation ne bouge pas derrière ; « Voir dans la conversation » ramène au
 * message entouré des autres. Ce que la relève ne transmet pas est dit, jamais présenté comme une absence.
 */
type Item = {
  entryId: string;
  outgoing: boolean;
  author: string | null;
  sentAt: string;
  text: string;
  media: number;
  when: { sentence: string; date: string | null } | null;
};
type Page = {
  items: Item[];
  authors: string[];
  hidden: boolean;
  next: { sortKey: string; id: string } | null;
  scannedTo: string | null;
};
type Choice = "tous" | "decisions" | FilterType;
const TYPES: Record<Choice, string> = {
  tous: "Tous les messages",
  reponses: "Réponses à toi",
  fichiers: "Fichiers",
  decisions: "Décisions",
  dates: "Dates ou échéances",
};

export function ThreadFilter({
  threadId,
  title,
  knownAuthors,
  onReveal,
  onClose,
}: {
  threadId: string;
  title: string;
  knownAuthors: string[];
  onReveal: (entryId: string) => void;
  onClose: () => void;
}) {
  const [type, setType] = useState<Choice>("reponses");
  const [author, setAuthor] = useState("tous");
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const path = (after: Page["next"]) => {
    const p = new URLSearchParams();
    if (type !== "tous") p.set("type", type);
    // « Vous » se demande par un auteur vide : un contact peut s'appeler « Vous ».
    if (author !== "tous") p.set("auteur", author === "moi" ? "" : author.slice(1));
    if (after) p.set("avant", `${after.sortKey}:${after.id}`);
    return `/api/messages/fils/${threadId}/filtre?${p}`;
  };
  const idle = type === "decisions" || (type === "tous" && author === "tous");
  const first = path(null);
  useEffect(() => {
    if (idle) return;
    let live = true;
    api<Page>(first).then(
      (p) => live && (setPage(p), setError("")),
      (e: Error) => live && setError(e.message || "La conversation n'a pas pu être lue."),
    );
    return () => {
      live = false;
    };
  }, [first, idle]);
  const change = (next: () => void) => {
    setPage(null);
    setError("");
    next();
  };
  const older = async () => {
    if (!page?.next) return;
    setLoading(true);
    try {
      const more = await api<Page>(path(page.next));
      setPage({ ...more, items: [...page.items, ...more.items], authors: [...new Set([...page.authors, ...more.authors])] });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };
  const authors = [...new Set([...knownAuthors, ...(page?.authors ?? [])])].sort((a, b) => a.localeCompare(b, "fr"));
  return (
    <Dialog open onClose={onClose} title="Filtrer la conversation" subtitle={title}>
      <div className="thread-infos">
        <div className={styles.filters} role="search" aria-label="Filtres de la conversation">
          <label className="field">
            <span>Montrer</span>
            <select
              className="select"
              value={type}
              onChange={(e) =>
                change(() => {
                  setType(e.target.value as Choice);
                  // On ne se répond pas à soi-même : « Vous » n'est pas proposé avec les réponses.
                  if (e.target.value === "reponses" && author === "moi") setAuthor("tous");
                })
              }
            >
              {(Object.keys(TYPES) as Choice[]).map((t) => (
                <option key={t} value={t}>
                  {TYPES[t]}
                </option>
              ))}
            </select>
          </label>
          {type !== "decisions" && (
            <label className="field">
              <span>De</span>
              <select className="select" value={author} onChange={(e) => change(() => setAuthor(e.target.value))}>
                <option value="tous">Tout le monde</option>
                {type !== "reponses" && <option value="moi">Vous</option>}
                {authors.map((a) => (
                  <option key={a} value={`:${a}`}>
                    {a}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <div className="thread-infos-panel" role="region" aria-label="Messages trouvés" tabIndex={0}>
          {type === "decisions" ? (
            <ThreadDecisions threadId={threadId} onShow={onReveal} />
          ) : idle ? (
            <p className="muted">Choisis ce que tu cherches, ou une personne.</p>
          ) : error ? (
            <p role="alert">{error}</p>
          ) : !page ? (
            <p role="status">Lecture…</p>
          ) : page.hidden ? (
            <p className="muted">Mode privé : SYLAS ne cherche pas de dates dans cette conversation.</p>
          ) : (
            <>
              {page.items.length === 0 && (
                <p className="muted" role="status">
                  Aucun message ne correspond
                  {page.next && page.scannedTo ? `, jusqu'au ${formatDayYear(page.scannedTo)}` : " dans ce qui a été relevé"}.
                </p>
              )}
              <ul className={styles.rows}>
                {page.items.map((i) => {
                  const who = i.outgoing ? "Vous" : (i.author ?? "Auteur inconnu");
                  return (
                    <li key={i.entryId} className={styles.item}>
                      <p className={styles.excerpt}>{i.when?.sentence ?? (i.text || "Pièce jointe")}</p>
                      <p className="tiny soft">
                        {who} · {formatDateTime(i.sentAt)}
                        {i.when?.date && ` · parle du ${formatDayYear(i.when.date)}`}
                        {i.media > 0 && ` · ${i.media} pièce${i.media > 1 ? "s" : ""}`}
                      </p>
                      <button type="button" className={styles.reveal} onClick={() => onReveal(i.entryId)}>
                        Voir dans la conversation
                        <span className="sr">
                          {" "}
                          : message de {who}, {formatDateTime(i.sentAt)}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {page.next && (
                <button type="button" className="btn small" disabled={loading} onClick={() => void older()}>
                  {loading ? "Lecture…" : "Regarder plus loin"}
                </button>
              )}
            </>
          )}
        </div>
        <p className="tiny soft">
          La relève ne transmet ni les mentions, ni les administrateurs, ni les sondages : SYLAS ne peut pas les filtrer.
        </p>
      </div>
    </Dialog>
  );
}
