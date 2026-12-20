"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Plan unique 35 : les gestes des doublons — ignorer, reporter, fusionner (avec un second accord pour
 * supprimer la fiche en double dans iCloud), annuler une fusion — et les cercles d'une fiche.
 */

export function DuplicateDecision({ a, b, label }: { a: string; b: string; label: string }) {
  const { busy, error, notice, run } = useAction();
  const decide = (decision: "ignored" | "postponed") =>
    run(
      () => api("/api/contacts/doublons", { body: { a, b, decision } }),
      decision === "ignored" ? "Paire ignorée : elle ne sera plus proposée." : "Paire reportée de 30 jours.",
    );
  return (
    <div className="cluster">
      <button type="button" className="btn small" disabled={busy} onClick={() => void decide("ignored")}>
        Ignorer<span className="sr"> : {label}</span>
      </button>
      <button type="button" className="btn small" disabled={busy} onClick={() => void decide("postponed")}>
        Reporter de 30 jours<span className="sr"> : {label}</span>
      </button>
      <Feedback error={error} notice={notice} />
    </div>
  );
}

type Side = { id: string; name: string; icloud: boolean };
export type ConflictRow = { field: string; label: string; a: string; b: string; text: boolean };

/**
 * Fusionner deux fiches. Le choix de la fiche gardée et de chaque valeur en désaccord se fait ici ; la
 * suppression de la fiche en double dans iCloud est une case à part, décochée.
 */
export function MergeForm({ a, b, conflicts, defaultKeep }: { a: Side; b: Side; conflicts: ConflictRow[]; defaultKeep: string }) {
  const router = useRouter();
  const { busy, error, notice, run } = useAction();
  const [keepId, setKeepId] = useState(defaultKeep);
  const keep = keepId === a.id ? a : b;
  const drop = keepId === a.id ? b : a;
  return (
    <form
      className="stack"
      aria-label="Fusionner les deux fiches"
      onSubmit={submitHandler(async (data) => {
        const choices: Record<string, string> = {};
        for (const c of conflicts) {
          const picked = String(data.get(`choice-${c.field}`) ?? "");
          if (picked === "both") choices[c.field] = "both";
          else if (picked) choices[c.field] = picked === keep.id ? "keep" : "drop";
        }
        const deleteRemote = data.get("deleteRemote") === "on";
        const question = `Fusionner « ${drop.name} » dans « ${keep.name} » ?${
          deleteRemote
            ? " La fiche en double sera aussi supprimée des contacts iCloud (iPhone, Mac)."
            : " La fiche en double reste dans iCloud."
        } Tu pourras annuler.`;
        if (!window.confirm(question)) return;
        const ok = await run(
          () => api("/api/contacts/fusions", { body: { keepId: keep.id, dropId: drop.id, choices, deleteRemote } }),
          "Fiches fusionnées.",
          { refresh: false },
        );
        if (ok) router.push(`/contacts/${keep.id}`);
      })}
    >
      <fieldset className="stack" style={{ gap: 6 }}>
        <legend className="lbl">Fiche à garder</legend>
        {[a, b].map((s) => (
          <label key={s.id} className="toggle">
            <input type="radio" name="keep" value={s.id} checked={keepId === s.id} onChange={() => setKeepId(s.id)} />
            <span>
              {s.name} <span className="tiny muted">({s.icloud ? "contacts iCloud" : "SYLAS seulement"})</span>
            </span>
          </label>
        ))}
      </fieldset>
      {conflicts.length === 0 ? (
        <p className="tiny muted">
          Aucun désaccord : chaque valeur présente d&apos;un seul côté est gardée, les listes s&apos;additionnent.
        </p>
      ) : (
        conflicts.map((c) => (
          <fieldset key={c.field} className="stack" style={{ gap: 6 }}>
            <legend className="lbl">{c.label}</legend>
            <label className="toggle">
              <input type="radio" name={`choice-${c.field}`} value={a.id} defaultChecked={!c.text && keepId === a.id} />
              <span style={{ whiteSpace: "pre-wrap" }}>{c.a}</span>
            </label>
            <label className="toggle">
              <input type="radio" name={`choice-${c.field}`} value={b.id} defaultChecked={!c.text && keepId === b.id} />
              <span style={{ whiteSpace: "pre-wrap" }}>{c.b}</span>
            </label>
            {c.text && (
              <label className="toggle">
                <input type="radio" name={`choice-${c.field}`} value="both" defaultChecked />
                <span>Garder les deux, l&apos;un sous l&apos;autre</span>
              </label>
            )}
          </fieldset>
        ))
      )}
      {drop.icloud && (
        <label className="toggle">
          <input type="checkbox" name="deleteRemote" />
          <span>
            Supprimer aussi « {drop.name} » des contacts iCloud (iPhone, Mac). Sans cette case, la fiche y reste et SYLAS l&apos;écarte.
          </span>
        </label>
      )}
      <div className="cluster">
        <button type="submit" className="btn" disabled={busy}>
          Fusionner
        </button>
        <Feedback error={error} notice={notice} />
      </div>
    </form>
  );
}

export function UndoMergeButton({ id, label }: { id: string; label: string }) {
  const { busy, error, notice, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => {
          if (window.confirm(`Annuler la fusion avec « ${label} » ? Les deux fiches redeviennent distinctes.`))
            void run(() => api(`/api/contacts/fusions/${id}/annuler`, { body: {} }), "Fusion annulée.");
        }}
      >
        Annuler la fusion<span className="sr"> avec {label}</span>
      </button>
      <Feedback error={error} notice={notice} />
    </>
  );
}

const CIRCLES = [
  { tag: "partenaire", label: "Couple" },
  { tag: "famille", label: "Famille" },
  { tag: "ami", label: "Amis" },
] as const;

/** Les cercles d'une personne (étiquettes partenaire, famille, ami) : ils rangent ses rendez-vous. */
export function CircleToggles({ personId, tags }: { personId: string; tags: string[] }) {
  const { busy, error, notice, run } = useAction();
  const [current, setCurrent] = useState(tags);
  return (
    <fieldset className="stack" style={{ gap: 6 }}>
      <legend className="lbl">Cercles</legend>
      <div className="cluster">
        {CIRCLES.map((c) => (
          <label key={c.tag} className="toggle">
            <input
              type="checkbox"
              checked={current.includes(c.tag)}
              disabled={busy}
              onChange={async (e) => {
                const before = current;
                const next = e.target.checked ? [...current, c.tag] : current.filter((t) => t !== c.tag);
                // La case suit le clic tout de suite ; un refus du serveur la remet comme avant.
                setCurrent(next);
                if (!(await run(() => api(`/api/people/${personId}`, { method: "PATCH", body: { tags: next } }), "Cercles enregistrés.")))
                  setCurrent(before);
              }}
            />
            <span>{c.label}</span>
          </label>
        ))}
      </div>
      <Feedback error={error} notice={notice} />
    </fieldset>
  );
}
