"use client";

import Link from "@/components/link";
import type { PersonChange } from "@/domains/crm/changes";
import { formatDayYear } from "../format";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import styles from "./relations.module.css";

/** L'historique des changements d'une fiche (Communication V7, étape 10C) : le fait, sa date, d'où SYLAS le tient. */
export type ChangeView = PersonChange & { learnedOn: string };
const FIELDS = {
  job_title: "Poste",
  organization: "Employeur",
  association: "Fonction associative",
  diploma: "Diplôme",
  move: "Déménagement (date seulement)",
} as const;

function ChangeItem({ change }: { change: ChangeView }) {
  const { busy, error, notice, run } = useAction();
  const what = change.newValue ?? change.oldValue ?? change.label;
  return (
    <li className={styles.item}>
      <div className={styles.head}>
        <span className={styles.name}>{change.label}</span>
        <span className="chip">{change.factOn ? formatDayYear(change.factOn) : "date inconnue"}</span>
      </div>
      {(change.oldValue || change.newValue) && (
        <dl className={styles.facts}>
          <div>
            <dt>Avant</dt>
            <dd>{change.oldValue ?? "rien de connu"}</dd>
          </div>
          <div>
            <dt>Après</dt>
            <dd>{change.newValue ?? "terminé ou retiré"}</dd>
          </div>
        </dl>
      )}
      <p className={styles.why}>
        Appris le {formatDayYear(change.learnedOn)} ·{" "}
        {change.sourceHref ? <Link href={change.sourceHref}>{change.source}</Link> : change.source}
      </p>
      {change.id && (
        <details>
          <summary className={`tiny ${styles.summary}`}>
            Corriger<span className="sr"> : {what}</span>
          </summary>
          <form
            className="cluster"
            aria-label={`Date du changement : ${what}`}
            onSubmit={submitHandler((data) =>
              run(
                () => api(`/api/contacts/changements/${change.id}`, { body: { factOn: String(data.get("factOn") ?? "") || null } }),
                "Date corrigée.",
              ),
            )}
          >
            <label className="field">
              <span>Date du fait</span>
              <input className="input" type="date" name="factOn" defaultValue={change.factOn ?? ""} />
            </label>
            <button type="submit" className="btn small" disabled={busy}>
              Enregistrer
            </button>
            {change.undo && (
              <button
                type="button"
                className="btn small danger"
                disabled={busy}
                onClick={() =>
                  window.confirm(
                    change.undo === "restore" ? "Remettre l'ancienne valeur dans la fiche ?" : "Retirer ce changement noté ?",
                  ) && void run(() => api("/api/contacts/a-completer/annuler", { body: { id: change.id } }))
                }
              >
                {change.undo === "restore" ? "Remettre l'ancienne valeur" : "Retirer"}
                <span className="sr"> : {what}</span>
              </button>
            )}
          </form>
        </details>
      )}
      <Feedback error={error} notice={notice} />
    </li>
  );
}

export function Changes({ personId, changes, today }: { personId: string; changes: ChangeView[]; today: string }) {
  const { busy, error, notice, run } = useAction();
  return (
    <div className="stack">
      {changes.length === 0 ? (
        <p className="empty">Aucun changement connu pour ce filtre.</p>
      ) : (
        <ol className={styles.list} aria-label="Changements, du plus récent au plus ancien">
          {changes.map((c) => (
            <ChangeItem key={c.key} change={c} />
          ))}
        </ol>
      )}
      <details>
        <summary className={`tiny ${styles.summary}`}>Noter un changement</summary>
        <form
          className={styles.form}
          aria-label="Noter un changement"
          onSubmit={submitHandler(async (data, form) => {
            const ok = await run(
              () =>
                api("/api/contacts/changements", {
                  body: {
                    personId,
                    field: String(data.get("field")),
                    oldValue: String(data.get("oldValue") ?? ""),
                    newValue: String(data.get("newValue") ?? ""),
                    factOn: String(data.get("factOn") ?? "") || null,
                  },
                }),
              "Changement noté. La fiche elle-même n'a pas changé.",
            );
            if (ok) form.reset();
          })}
        >
          <div className="form-grid">
            <label className="field">
              <span>Quoi</span>
              <select className="select" name="field">
                {Object.entries(FIELDS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Avant (facultatif)</span>
              <input className="input" name="oldValue" maxLength={200} autoComplete="off" />
            </label>
            <label className="field">
              <span>Après</span>
              <input className="input" name="newValue" maxLength={200} autoComplete="off" />
            </label>
            <label className="field">
              <span>Date du fait</span>
              <input className="input" name="factOn" type="date" max={today} />
            </label>
          </div>
          <p className={styles.why}>Pour un déménagement, SYLAS ne garde que la date : ni l&apos;ancienne adresse, ni la nouvelle.</p>
          <div>
            <button type="submit" className="btn small" disabled={busy}>
              Noter
            </button>
          </div>
        </form>
      </details>
      <Feedback error={error} notice={notice} />
    </div>
  );
}
