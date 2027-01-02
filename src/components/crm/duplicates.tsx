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

type Side = { id: string; name: string; icloud: boolean; /** Son carnet iCloud accepte une suppression. */ deletable: boolean };
export type ConflictRow = {
  field: string;
  label: string;
  a: string;
  b: string;
  text: boolean;
  /** Alex peut aussi écrire sa propre valeur. */ custom: boolean;
};
/** Une ligne de la fiche complète : ce que dit chaque fiche, et la réunion des deux pour une liste. */
export type PreviewRow = { field: string; label: string; a: string; b: string; both: string };

/**
 * Fusionner deux fiches (plan unique 35 ; aperçu et iPhone le 2 janvier 2027). Alex voit la fiche complète avant de
 * valider : ce qui manque d'un côté vient de l'autre, chaque ligne dit d'où elle vient, et seuls les vrais désaccords
 * demandent un choix. La suppression du doublon dans iCloud est cochée d'office, et se décoche.
 */
export function MergeForm({
  a,
  b,
  rows,
  conflicts,
  defaultKeep,
}: {
  a: Side;
  b: Side;
  rows: PreviewRow[];
  conflicts: ConflictRow[];
  defaultKeep: string;
}) {
  const router = useRouter();
  const { busy, error, notice, run } = useAction();
  const [keepId, setKeepId] = useState(defaultKeep);
  // Un désaccord suit la fiche gardée tant qu'Alex n'a pas choisi lui-même ; deux textes se gardent l'un sous l'autre.
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [written, setWritten] = useState<Record<string, string>>({});
  const keep = keepId === a.id ? a : b;
  const drop = keepId === a.id ? b : a;
  const choiceOf = (c: ConflictRow) => picked[c.field] ?? (c.text ? "both" : keepId);
  const conflict = (field: string) => conflicts.find((c) => c.field === field);
  const preview = rows
    .filter((r) => r.a || r.b)
    .map((r) => {
      const c = conflict(r.field);
      if (c) {
        const choice = choiceOf(c);
        if (choice === "custom") return { ...r, value: written[r.field]?.trim() || "…", from: "Écrit par toi" };
        if (choice === "both") return { ...r, value: `${r.a}\n\n${r.b}`, from: "A + B" };
        return { ...r, value: choice === a.id ? r.a : r.b, from: choice === a.id ? "Fiche A" : "Fiche B" };
      }
      if (r.a === r.b) return { ...r, value: r.a, from: "Les deux" };
      if (!r.b) return { ...r, value: r.a, from: "Fiche A" };
      if (!r.a) return { ...r, value: r.b, from: "Fiche B" };
      return { ...r, value: r.both, from: "A + B" };
    });
  return (
    <form
      className="stack"
      aria-label="Fusionner les deux fiches"
      onSubmit={submitHandler(async (data) => {
        const choices: Record<string, string> = {};
        const custom: Record<string, string> = {};
        for (const c of conflicts) {
          const choice = choiceOf(c);
          if (choice === "custom") {
            const value = written[c.field]?.trim();
            if (!value) return;
            custom[c.field] = value;
          } else if (choice === "both") choices[c.field] = "both";
          else choices[c.field] = choice === keep.id ? "keep" : "drop";
        }
        const deleteRemote = data.get("deleteRemote") === "on";
        const question = `Fusionner « ${drop.name} » dans « ${keep.name} » ?${
          deleteRemote
            ? " La fiche en double sera aussi supprimée des contacts iCloud (iPhone, Mac)."
            : drop.icloud
              ? " La fiche en double reste dans iCloud."
              : ""
        } Tu pourras annuler.`;
        if (!window.confirm(question)) return;
        const ok = await run(
          () => api("/api/contacts/fusions", { body: { keepId: keep.id, dropId: drop.id, choices, custom, deleteRemote } }),
          "Fiches fusionnées.",
          { refresh: false },
        );
        if (ok) router.push(`/contacts/${keep.id}`);
      })}
    >
      <fieldset className="stack" style={{ gap: 6 }}>
        <legend className="lbl">Fiche à garder</legend>
        {[a, b].map((s, i) => (
          <label key={s.id} className="toggle">
            <input type="radio" name="keep" value={s.id} checked={keepId === s.id} onChange={() => setKeepId(s.id)} />
            <span>
              Fiche {i === 0 ? "A" : "B"} : {s.name}{" "}
              <span className="tiny muted">({s.icloud ? "contacts iCloud" : "SYLAS seulement"})</span>
            </span>
          </label>
        ))}
      </fieldset>

      <section className="stack" style={{ gap: 8 }} aria-labelledby="fiche-complete">
        <h3 id="fiche-complete" className="lbl">
          La fiche complète
        </h3>
        <p className="tiny muted">Ce qui manque d&apos;un côté est pris de l&apos;autre ; les listes s&apos;additionnent.</p>
        <dl className="merge-preview">
          {preview.map((r) => (
            <div key={r.field} data-conflict={conflict(r.field) ? "" : undefined}>
              <dt>{r.label}</dt>
              <dd style={{ whiteSpace: "pre-wrap" }}>{r.value}</dd>
              <dd className="merge-from">{r.from}</dd>
            </div>
          ))}
        </dl>
      </section>

      {conflicts.length === 0 ? (
        <p className="tiny muted">Aucun désaccord entre les deux fiches : rien à trancher.</p>
      ) : (
        conflicts.map((c) => (
          <fieldset key={c.field} className="stack merge-conflict" style={{ gap: 6 }}>
            <legend className="lbl">Désaccord : {c.label}</legend>
            {[
              { value: a.id, text: c.a },
              { value: b.id, text: c.b },
            ].map((o) => (
              <label key={o.value} className="toggle">
                <input
                  type="radio"
                  name={`choice-${c.field}`}
                  value={o.value}
                  checked={choiceOf(c) === o.value}
                  onChange={() => setPicked({ ...picked, [c.field]: o.value })}
                />
                <span style={{ whiteSpace: "pre-wrap" }}>{o.text}</span>
              </label>
            ))}
            {c.text && (
              <label className="toggle">
                <input
                  type="radio"
                  name={`choice-${c.field}`}
                  value="both"
                  checked={choiceOf(c) === "both"}
                  onChange={() => setPicked({ ...picked, [c.field]: "both" })}
                />
                <span>Garder les deux, l&apos;un sous l&apos;autre</span>
              </label>
            )}
            {c.custom && (
              <>
                <label className="toggle">
                  <input
                    type="radio"
                    name={`choice-${c.field}`}
                    value="custom"
                    checked={choiceOf(c) === "custom"}
                    onChange={() => setPicked({ ...picked, [c.field]: "custom" })}
                  />
                  <span>Écrire autre chose</span>
                </label>
                {choiceOf(c) === "custom" && (
                  <label className="field">
                    <span>{c.label} à garder</span>
                    <input
                      className="input"
                      required
                      maxLength={200}
                      autoComplete="off"
                      value={written[c.field] ?? ""}
                      onChange={(e) => setWritten({ ...written, [c.field]: e.target.value })}
                    />
                  </label>
                )}
              </>
            )}
          </fieldset>
        ))
      )}

      {(a.icloud || b.icloud) && (
        <section className="stack merge-phone" style={{ gap: 8 }} aria-labelledby="fusion-iphone">
          <h3 id="fusion-iphone" className="lbl">
            Et sur ton iPhone ?
          </h3>
          {drop.icloud ? (
            <>
              <p>
                Aujourd&apos;hui{keep.icloud ? ", deux fiches" : ""} : {keep.icloud ? `« ${keep.name} » et ` : ""}« {drop.name} ». Après la
                fusion : {keep.icloud ? `une seule fiche complète, « ${keep.name} »` : "plus de fiche, elle n'existe que dans SYLAS"}, si le
                doublon est supprimé.
              </p>
              {drop.deletable ? (
                <label className="toggle">
                  <input type="checkbox" name="deleteRemote" defaultChecked />
                  <span>Supprimer le doublon « {drop.name} » d&apos;iCloud, donc aussi de l&apos;iPhone et du Mac</span>
                </label>
              ) : (
                <p className="tiny muted">
                  Son carnet iCloud est en lecture seule : le doublon restera sur l&apos;iPhone, et SYLAS le cachera.
                </p>
              )}
              <p className="tiny muted">
                « Annuler la fusion » recrée la fiche supprimée. Sans cette case, le doublon reste sur ton iPhone et SYLAS le cache.
              </p>
            </>
          ) : (
            <p>Ton iPhone garde une seule fiche, « {keep.name} », complétée. L&apos;autre n&apos;existe que dans SYLAS.</p>
          )}
        </section>
      )}
      <div className="cluster">
        <button type="submit" className="btn primary" disabled={busy}>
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
