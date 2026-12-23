"use client";

import { useState } from "react";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { NodePicker, type PickedNode } from "./node-picker";

export type LinkTypeOption = { id: string; label: string };

/**
 * Déclarer un lien précis (Communication V7, étape 09C) : « [l'autre] est [parent, partenaire, ami…] de [nom] ». L'autre peut
 * n'être qu'un nom : il devient une mention, sans fiche ni copie dans iCloud. Rien n'est déduit d'un lien déclaré.
 */
export function LinkForm({ of, name, types }: { of: { personId: string } | { mentionId: string }; name: string; types: LinkTypeOption[] }) {
  const { busy, error, notice, run } = useAction();
  const [chosen, setChosen] = useState<PickedNode | null>(null);
  const [text, setText] = useState("");
  const [version, setVersion] = useState(0);
  const label = text.trim();
  const ownId = "personId" in of ? of.personId : of.mentionId;
  return (
    <form
      className="stack"
      aria-label="Déclarer un lien"
      onSubmit={submitHandler(async (data, form) => {
        const other = chosen ? (chosen.kind === "mention" ? { mentionId: chosen.id } : { personId: chosen.id }) : { label };
        const ok = await run(
          () =>
            api("/api/contacts/liens", {
              body: {
                of,
                other,
                typeId: String(data.get("typeId")),
                startedOn: String(data.get("startedOn") ?? "") || null,
                endedOn: String(data.get("endedOn") ?? "") || null,
              },
            }),
          "Lien déclaré.",
        );
        if (!ok) return;
        form.reset();
        setChosen(null);
        setText("");
        setVersion((v) => v + 1);
      })}
    >
      <NodePicker key={version} label="Qui ?" value={chosen} onChange={setChosen} onText={setText} organizations={false} exclude={ownId} />
      {!chosen && label.length > 0 && (
        <p className="tiny muted">
          Sans choix dans la liste, « {label} » est noté comme un proche sans fiche : rien n&apos;est ajouté à ton carnet.
        </p>
      )}
      <div className="form-grid">
        <label className="field">
          <span>Est, pour {name}</span>
          <select className="select" name="typeId" required defaultValue="">
            <option value="" disabled>
              Choisir…
            </option>
            {types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Depuis (si connu)</span>
          <input className="input" type="date" name="startedOn" />
        </label>
        <label className="field">
          <span>Jusqu&apos;au (si terminé)</span>
          <input className="input" type="date" name="endedOn" />
        </label>
      </div>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn small" disabled={busy || (!chosen && !label)}>
          Déclarer le lien
        </button>
      </div>
    </form>
  );
}

/** Terminer (avec sa date) ou retirer un lien déclaré ; valider ou écarter une suggestion. */
export function LinkActions({
  id,
  other,
  suggested,
  ended,
  endable = true,
}: {
  id: string;
  other: string;
  suggested: boolean;
  ended: boolean;
  /** Une filiation ne prend pas fin : elle se retire seulement si elle est fausse. */
  endable?: boolean;
}) {
  const { busy, error, run } = useAction();
  const [ending, setEnding] = useState(false);
  const url = `/api/contacts/liens/${id}`;
  if (suggested)
    return (
      <span className="cluster">
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() => run(() => api(url, { body: { decision: "validated" } }))}
        >
          Valider<span className="sr"> le lien avec {other}</span>
        </button>
        <button type="button" className="btn small" disabled={busy} onClick={() => run(() => api(url, { body: { decision: "rejected" } }))}>
          Écarter<span className="sr"> le lien avec {other}</span>
        </button>
        <Feedback error={error} />
      </span>
    );
  return (
    <span className="cluster">
      {endable && !ended && !ending && (
        <button type="button" className="btn small" onClick={() => setEnding(true)}>
          Terminer<span className="sr"> le lien avec {other}</span>
        </button>
      )}
      {ending && !ended && (
        <form
          className="cluster"
          aria-label={`Terminer le lien avec ${other}`}
          onSubmit={submitHandler(async (data) => {
            if (await run(() => api(url, { method: "PATCH", body: { endedOn: String(data.get("endedOn")) } }))) setEnding(false);
          })}
        >
          <label className="field">
            <span>Terminé le</span>
            <input className="input" type="date" name="endedOn" required />
          </label>
          <button type="submit" className="btn small" disabled={busy}>
            Confirmer
          </button>
          <button type="button" className="btn small" onClick={() => setEnding(false)}>
            Annuler
          </button>
        </form>
      )}
      <button
        type="button"
        className="btn small danger"
        disabled={busy}
        onClick={() =>
          window.confirm(
            `Retirer le lien avec « ${other} » ?${endable && !ended ? " S'il a existé puis pris fin, choisis plutôt « Terminer »." : ""}`,
          ) && run(() => api(url, { method: "DELETE" }))
        }
      >
        Retirer<span className="sr"> le lien avec {other}</span>
      </button>
      <Feedback error={error} />
    </span>
  );
}
