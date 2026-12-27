"use client";

import Link from "@/components/link";
import { useState } from "react";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import styles from "./important-suggestions.module.css";

/**
 * Suggestions « Important » (V7 M5, étape 11B) : le motif, Valider ou Ignorer. Rien n'entre dans Important sans ce
 * geste ; une suggestion ignorée ne revient pas avec les mêmes motifs, et « Annuler » la remet tout de suite.
 */
export type ImportantSuggestionView = { mailId: string; subject: string; from: string; why: string; href: string };

export function ImportantSuggestions({ items, single = false }: { items: ImportantSuggestionView[]; single?: boolean }) {
  const { busy, error, run } = useAction();
  const [ignored, setIgnored] = useState<{ mailId: string; subject: string } | null>(null);
  if (!items.length && !ignored) return null;
  const decide = async (mailId: string, value: boolean, subject: string) => {
    if (await run(() => api("/api/mails/important/ignorer", { body: { mailId, ignored: value } })))
      setIgnored(value ? { mailId, subject } : null);
  };
  return (
    <section className={single ? styles.box : `${styles.box} ${styles.inList}`} aria-label="Suggestions Important">
      {!single && items.length > 0 && (
        <h3 className="lbl tiny">
          <span>À valider</span>
          <span>{items.length}</span>
        </h3>
      )}
      <ul className={styles.list}>
        {items.map((s) => (
          <li key={s.mailId} className={styles.row}>
            <p className={styles.text}>
              {single ? (
                <strong>Important ?</strong>
              ) : (
                <>
                  <Link href={s.href} className={styles.subject}>
                    {s.subject}
                  </Link>
                  <span className="tiny soft">{s.from}</span>
                </>
              )}
              <span className="tiny">{s.why}</span>
            </p>
            <span className="cluster">
              <button
                type="button"
                className="btn small primary"
                disabled={busy}
                onClick={() => void run(() => api("/api/mails/gerer", { body: { mailIds: [s.mailId], action: "star" } }))}
              >
                Valider{!single && <span className="sr"> comme important : {s.subject}</span>}
              </button>
              <button type="button" className="btn small" disabled={busy} onClick={() => void decide(s.mailId, true, s.subject)}>
                Ignorer{!single && <span className="sr"> la suggestion : {s.subject}</span>}
              </button>
            </span>
          </li>
        ))}
      </ul>
      {ignored && !items.some((s) => s.mailId === ignored.mailId) && (
        <p role="status" className="tiny cluster">
          <span>Suggestion ignorée{single ? "" : ` : ${ignored.subject}`}.</span>
          <button type="button" className="btn small" disabled={busy} onClick={() => void decide(ignored.mailId, false, ignored.subject)}>
            Annuler
          </button>
        </p>
      )}
      <Feedback error={error} />
    </section>
  );
}
