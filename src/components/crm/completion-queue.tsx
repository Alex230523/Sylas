"use client";

import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { QueueItem } from "@/domains/crm/completion";
import { submitHandler } from "../forms";
import { api } from "../use-api";
import styles from "./completion-queue.module.css";

/**
 * Communication V7, étape 08B : une question de la file « À compléter », la même sur la page de la file, sur
 * la fiche et dans Aujourd'hui (une seule file, donc une réponse vaut partout). Chaque carte montre le fait
 * qui motive la question, sa source et sa date, l'avant et l'après ; une mise à jour se défait d'un clic.
 */

type Decision = "confirm" | "correct" | "unknown" | "later" | "never";
type Answer = { changes: number; changeIds: string[] };

const DONE: Record<Decision, string> = {
  confirm: "Réponse enregistrée.",
  correct: "Correction enregistrée.",
  unknown: "Noté : la question ne reviendra qu'avec un élément nouveau.",
  later: "Question reportée d'une semaine.",
  never: "Cette question ne sera plus posée pour cette fiche.",
};

export function CompletionQueue({
  items,
  showPerson = true,
  empty,
  label,
}: {
  items: QueueItem[];
  showPerson?: boolean;
  empty: string;
  label: string;
}) {
  const router = useRouter();
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ fingerprint: string; text: string } | null>(null);
  const [done, setDone] = useState<{ text: string; changeIds: string[] } | null>(null);

  const answer = async (item: QueueItem, decision: Decision, extra: { value?: string; choiceId?: string } = {}) => {
    setBusy(item.fingerprint);
    setError(null);
    try {
      const result = await api<Answer>("/api/contacts/a-completer", { body: { fingerprint: item.fingerprint, decision, ...extra } });
      setHidden((h) => new Set([...h, item.fingerprint]));
      const who = item.personName ? ` (${item.personName})` : "";
      setDone({
        text: result.changes
          ? `Fiche mise à jour${who} : l'ancienne valeur est gardée dans son historique.`
          : `${DONE[decision]}${who ? ` ${who.trim()}` : ""}`,
        changeIds: result.changeIds,
      });
      router.refresh();
    } catch (e) {
      setError({ fingerprint: item.fingerprint, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const undo = async (ids: string[]) => {
    setError(null);
    try {
      for (const id of ids) await api("/api/contacts/a-completer/annuler", { body: { id } });
      setDone({ text: "Ancienne valeur remise.", changeIds: [] });
      router.refresh();
    } catch (e) {
      setDone({ text: (e as Error).message, changeIds: [] });
    }
  };

  const shown = items.filter((i) => !hidden.has(i.fingerprint));
  return (
    <div className="stack">
      <p role="status" className="tiny" aria-live="polite">
        {done?.text}{" "}
        {done && done.changeIds.length > 0 && (
          <button type="button" className="btn small" onClick={() => void undo(done.changeIds)}>
            Annuler
          </button>
        )}
      </p>
      {shown.length === 0 ? (
        <p className="muted">{empty}</p>
      ) : (
        <ul className="list" style={{ gap: 12 }} aria-label={label}>
          {shown.map((item) => (
            <li key={item.fingerprint}>
              <QueueCard
                item={item}
                showPerson={showPerson}
                busy={busy === item.fingerprint}
                error={error?.fingerprint === item.fingerprint ? error.text : ""}
                onAnswer={(decision, extra) => answer(item, decision, extra)}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function QueueCard({
  item,
  showPerson,
  busy,
  error,
  onAnswer,
}: {
  item: QueueItem;
  showPerson: boolean;
  busy: boolean;
  error: string;
  onAnswer: (decision: Decision, extra?: { value?: string; choiceId?: string }) => Promise<void>;
}) {
  const [correcting, setCorrecting] = useState(false);
  const about = item.personName ? ` : ${item.personName}` : "";
  const textual = item.correct === "text";
  return (
    <article className={styles.card} aria-label={`${item.question}${about}`}>
      <p style={{ fontWeight: 600 }}>
        {showPerson && item.personName && (
          <>
            {item.personId ? <Link href={`/contacts/${item.personId}`}>{item.personName}</Link> : <span>{item.personName}</span>}
            {" · "}
          </>
        )}
        {item.question}
      </p>
      <p className="tiny">{item.reason}</p>
      {(item.current || item.proposed) && (
        <dl className={`tiny ${styles.diff}`}>
          {item.current && (
            <div>
              <dt className="muted">Actuellement</dt>
              <dd>{item.current}</dd>
            </div>
          )}
          {item.proposed && (
            <div>
              <dt className="muted">Proposé</dt>
              <dd>{item.proposed}</dd>
            </div>
          )}
        </dl>
      )}
      <p className="tiny muted">
        Source : {item.source.href ? <Link href={item.source.href}>{item.source.label}</Link> : item.source.label}
      </p>
      <div className="cluster" style={{ marginTop: 6 }}>
        {item.kind === "duplicate" && item.href && (
          <Link className="btn small primary" href={item.href}>
            Comparer les fiches<span className="sr">{about}</span>
          </Link>
        )}
        {item.confirmLabel && (
          <button type="button" className="btn small primary" disabled={busy} onClick={() => void onAnswer("confirm")}>
            {item.confirmLabel}
            <span className="sr">{about}</span>
          </button>
        )}
        {(item.correct || item.correctLabel) && item.kind !== "duplicate" && item.kind !== "no_interaction" && (
          <button
            type="button"
            className="btn small"
            disabled={busy}
            aria-expanded={item.correct ? correcting : undefined}
            onClick={() => (item.correct ? setCorrecting((c) => !c) : void onAnswer("correct"))}
          >
            {item.correctLabel || "Corriger"}
            <span className="sr">{about}</span>
          </button>
        )}
        <button type="button" className="btn small" disabled={busy} onClick={() => void onAnswer("unknown")}>
          Je ne sais pas<span className="sr">{about}</span>
        </button>
        <button type="button" className="btn small" disabled={busy} onClick={() => void onAnswer("later")}>
          Plus tard<span className="sr">{about}</span>
        </button>
        <button type="button" className="btn small" disabled={busy} onClick={() => void onAnswer("never")}>
          Ne plus demander<span className="sr">{about}</span>
        </button>
      </div>
      {correcting && (
        <form
          className="cluster"
          style={{ marginTop: 6 }}
          aria-label={`${item.correctLabel}${about}`}
          onSubmit={submitHandler(async (data) => {
            if (textual) await onAnswer("correct", { value: String(data.get("value") ?? "").trim() });
            else await onAnswer("correct", { choiceId: String(data.get("choiceId") ?? "") });
          })}
        >
          {textual ? (
            <label className="field" style={{ flex: "1 1 220px" }}>
              <span>Bonne valeur</span>
              <input className="input" name="value" required maxLength={320} defaultValue={item.proposed ?? item.current ?? ""} />
            </label>
          ) : (
            <label className="field" style={{ flex: "1 1 220px" }}>
              <span>Fiche</span>
              <select className="select" name="choiceId" required defaultValue="">
                <option value="" disabled>
                  Choisir…
                </option>
                {item.choices.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button type="submit" className="btn small primary" disabled={busy} style={{ alignSelf: "end" }}>
            Enregistrer
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="alert" data-tone="critical">
          {error}
        </p>
      )}
    </article>
  );
}

/** L'historique des compléments d'une fiche, avec Annuler sur ce qui peut encore l'être. */
export function UndoFieldChange({ id, label }: { id: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  return (
    <span className="cluster">
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setMessage("");
          try {
            await api("/api/contacts/a-completer/annuler", { body: { id } });
            router.refresh();
          } catch (e) {
            setMessage((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        Annuler<span className="sr"> : {label}</span>
      </button>
      {message && (
        <span role="alert" className="tiny">
          {message}
        </span>
      )}
    </span>
  );
}
