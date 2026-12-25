"use client";

import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import styles from "./person-details.module.css";

const PATH = "/api/contacts/affiliations";

/** Parcours professionnel ou associatif (V7, étape 14A) : un poste actuel ou passé, avec ses dates si elles sont connues. */
export function AffiliationForm({ personId }: { personId: string }) {
  const { busy, error, notice, run } = useAction();
  return (
    <details>
      <summary className={`tiny ${styles.summary}`}>Ajouter un poste ou une fonction</summary>
      <form
        className="stack"
        aria-label="Ajouter un poste ou une fonction"
        onSubmit={submitHandler(async (data, form) => {
          const text = (key: string) => String(data.get(key) ?? "") || null;
          const ok = await run(
            () =>
              api(PATH, {
                body: {
                  personId,
                  organization: text("organization"),
                  role: text("role"),
                  startedOn: text("startedOn"),
                  endedOn: text("endedOn"),
                  past: data.get("past") === "on",
                },
              }),
            "Ajouté au parcours.",
          );
          if (ok) form.reset();
        })}
      >
        <div className="form-grid">
          <label className="field">
            <span>Organisation</span>
            <input className="input" name="organization" required maxLength={200} autoComplete="off" />
          </label>
          <label className="field">
            <span>Poste ou fonction (facultatif)</span>
            <input className="input" name="role" maxLength={120} autoComplete="off" />
          </label>
          <label className="field">
            <span>Depuis (facultatif)</span>
            <input className="input" name="startedOn" type="date" />
          </label>
          <label className="field">
            <span>Jusqu&apos;au (facultatif)</span>
            <input className="input" name="endedOn" type="date" />
          </label>
        </div>
        <label className="toggle">
          <input type="checkbox" name="past" /> Terminé, même sans date
        </label>
        <div>
          <button type="submit" className="btn small" disabled={busy}>
            Ajouter
          </button>
        </div>
      </form>
      <Feedback error={error} notice={notice} />
    </details>
  );
}

/** Terminer un poste aujourd'hui : il reste dans le parcours. */
export function EndAffiliation({ id, label, today }: { id: string; label: string; today: string }) {
  const { busy, error, notice, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() =>
          window.confirm(`Terminer « ${label} » aujourd'hui ? Le poste reste dans le parcours.`) &&
          run(() => api(`${PATH}/${id}`, { method: "PATCH", body: { endedOn: today } }))
        }
      >
        Terminer<span className="sr"> {label}</span>
      </button>
      <Feedback error={error} notice={notice} />
    </>
  );
}
