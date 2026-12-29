"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Formulaires d'Objectifs › Apprendre (ADR 0075) : la fiche d'un
 * apprentissage, son plan, le temps passé, une tâche reliée. Chaque écriture
 * passe par une action.
 */
export type Option = { id: string; label: string };

const text = (value: FormDataEntryValue | null) => String(value ?? "").trim();
const optional = (value: FormDataEntryValue | null) => text(value) || null;
const number = (value: FormDataEntryValue | null) => {
  const raw = text(value).replace(/\s/g, "").replace(",", ".");
  return raw ? Number(raw) : null;
};

export type LearningValues = {
  id: string;
  title: string;
  aim: string | null;
  kind: string;
  stage: string;
  targetHours: number | null;
  startedOn: string | null;
  targetOn: string | null;
};

/** Ajouter un apprentissage (le strict nécessaire), ou modifier sa fiche. */
export function LearningForm({ learning, kinds, stages }: { learning?: LearningValues; kinds: Option[]; stages: Option[] }) {
  const router = useRouter();
  const { busy, error, notice, run } = useAction();
  const editing = Boolean(learning);
  return (
    <form
      className="form-grid"
      aria-label={editing ? "Modifier l'apprentissage" : "Ajouter un apprentissage"}
      onSubmit={submitHandler(async (data, form) => {
        const body = {
          title: text(data.get("title")),
          kind: text(data.get("kind")),
          stage: text(data.get("stage")),
          aim: optional(data.get("aim")),
          targetHours: number(data.get("targetHours")),
          targetOn: optional(data.get("targetOn")),
          ...(editing ? { startedOn: optional(data.get("startedOn")) } : {}),
        };
        if (editing) {
          await run(() => api(`/api/objectifs/apprendre/${learning!.id}`, { method: "PATCH", body }), "Enregistré.");
        } else {
          const ok = await run(async () => {
            const { id } = await api<{ id: string }>("/api/objectifs/apprendre", { body });
            // La liste d'envies se remplit sans quitter la page ; un apprentissage commencé s'ouvre pour faire son plan.
            if (body.stage !== "wish") router.push(`/objectifs/perso/apprendre/${id}`);
          });
          if (ok) form.reset();
        }
      })}
    >
      <label className="field" style={{ gridColumn: "1 / -1" }}>
        <span>Ce que je veux apprendre</span>
        <input
          className="input"
          name="title"
          required
          maxLength={200}
          defaultValue={learning?.title}
          placeholder="Le néerlandais, la soudure, la comptabilité…"
        />
      </label>
      <label className="field">
        <span>Sorte</span>
        <select className="select" name="kind" defaultValue={learning?.kind ?? "skill"}>
          {kinds.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>État</span>
        <select className="select" name="stage" defaultValue={learning?.stage ?? "wish"}>
          {stages.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Durée visée (heures)</span>
        <input
          className="input"
          name="targetHours"
          inputMode="decimal"
          defaultValue={learning?.targetHours ?? ""}
          placeholder="vide : je suis le plan"
        />
      </label>
      <label className="field">
        <span>Échéance</span>
        <input className="input" type="date" name="targetOn" defaultValue={learning?.targetOn ?? ""} />
      </label>
      {editing && (
        <label className="field">
          <span>Commencé le</span>
          <input className="input" type="date" name="startedOn" defaultValue={learning?.startedOn ?? ""} />
        </label>
      )}
      <label className="field" style={{ gridColumn: "1 / -1" }}>
        <span>Objectif : ce que je saurai ou saurai faire</span>
        <textarea className="input" name="aim" rows={editing ? 3 : 2} maxLength={2000} defaultValue={learning?.aim ?? ""} />
      </label>
      <div style={{ gridColumn: "1 / -1" }}>
        <Feedback error={error} notice={notice} />
        <button type="submit" className="btn small" disabled={busy}>
          {editing ? "Enregistrer" : "Ajouter"}
        </button>
      </div>
    </form>
  );
}

/** Changer l'état d'un clic : « Je commence », « Acquis », « En pause »… */
export function LearningStageButton({ id, stage, label, title }: { id: string; stage: string; label: string; title: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => void run(() => api(`/api/objectifs/apprendre/${id}`, { method: "PATCH", body: { stage } }))}
      >
        {label}
        <span className="sr"> : {title}</span>
      </button>
      <Feedback error={error} />
    </>
  );
}

export function LearningRemove({ id, title }: { id: string; title: string }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => {
          if (!window.confirm(`Retirer « ${title} » ? Les tâches reliées restent dans Tâches.`)) return;
          void run(async () => {
            await api(`/api/objectifs/apprendre/${id}`, { method: "DELETE" });
            router.push("/objectifs/perso#apprendre");
          });
        }}
      >
        Retirer
      </button>
      <Feedback error={error} />
    </>
  );
}

/** Une étape du plan : la case qui la coche, et son retrait. */
export function StepRow({ id, label, done, detail }: { id: string; label: string; done: boolean; detail: string }) {
  const { busy, error, run } = useAction();
  // La case répond tout de suite ; elle revient à l'état enregistré si l'écriture échoue ou si la page relue dit autre chose.
  const [checked, setChecked] = useState(done);
  const [saved, setSaved] = useState(done);
  if (saved !== done) {
    setSaved(done);
    setChecked(done);
  }
  return (
    <li className="row" style={{ flexWrap: "wrap" }}>
      <label className="cluster" style={{ gap: 6, flex: "1 1 240px", minHeight: 44 }}>
        <input
          type="checkbox"
          checked={checked}
          disabled={busy}
          onChange={(e) => {
            const next = e.currentTarget.checked;
            setChecked(next);
            void run(() => api(`/api/objectifs/etapes/${id}`, { method: "PATCH", body: { done: next } })).then((ok) => {
              if (!ok) setChecked(done);
            });
          }}
        />
        <span>
          {label}
          {detail && <span className="tiny soft"> · {detail}</span>}
        </span>
      </label>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => void run(() => api(`/api/objectifs/etapes/${id}`, { method: "DELETE" }))}
      >
        Retirer<span className="sr"> l&apos;étape : {label}</span>
      </button>
      <Feedback error={error} />
    </li>
  );
}

export function StepAdd({ goalId }: { goalId: string }) {
  const { busy, error, run } = useAction();
  return (
    <form
      className="cluster"
      aria-label="Ajouter une étape"
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(() =>
          api(`/api/objectifs/apprendre/${goalId}/etapes`, {
            body: { label: text(data.get("label")), dueOn: optional(data.get("dueOn")) },
          }),
        );
        if (ok) form.reset();
      })}
    >
      <label className="field" style={{ flex: "1 1 240px" }}>
        <span>Nouvelle étape</span>
        <input className="input" name="label" required maxLength={200} />
      </label>
      <label className="field">
        <span>Pour le</span>
        <input className="input" type="date" name="dueOn" />
      </label>
      <button type="submit" className="btn small" disabled={busy}>
        Ajouter l&apos;étape
      </button>
      <Feedback error={error} />
    </form>
  );
}

export function TimeAdd({ goalId }: { goalId: string }) {
  const { busy, error, run } = useAction();
  return (
    <form
      className="cluster"
      aria-label="Noter du temps"
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(() =>
          api(`/api/objectifs/apprendre/${goalId}/temps`, {
            body: { minutes: number(data.get("minutes")), spentOn: optional(data.get("spentOn")), note: optional(data.get("note")) },
          }),
        );
        if (ok) form.reset();
      })}
    >
      <label className="field">
        <span>Minutes</span>
        <input className="input" name="minutes" type="number" min={1} max={1440} step={1} required style={{ width: "7rem" }} />
      </label>
      <label className="field">
        <span>Le (vide : aujourd&apos;hui)</span>
        <input className="input" type="date" name="spentOn" />
      </label>
      <label className="field" style={{ flex: "1 1 200px" }}>
        <span>Note</span>
        <input className="input" name="note" maxLength={200} />
      </label>
      <button type="submit" className="btn small" disabled={busy}>
        Noter le temps
      </button>
      <Feedback error={error} />
    </form>
  );
}

export function TimeRemove({ id, label }: { id: string; label: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => void run(() => api(`/api/objectifs/temps/${id}`, { method: "DELETE" }))}
      >
        Retirer<span className="sr"> : {label}</span>
      </button>
      <Feedback error={error} />
    </>
  );
}

export function TaskAdd({ goalId }: { goalId: string }) {
  const { busy, error, run } = useAction();
  return (
    <form
      className="cluster"
      aria-label="Créer une tâche reliée"
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(() => api(`/api/objectifs/apprendre/${goalId}/taches`, { body: { title: text(data.get("title")) } }));
        if (ok) form.reset();
      })}
    >
      <label className="field" style={{ flex: "1 1 240px" }}>
        <span>Nouvelle tâche reliée</span>
        <input className="input" name="title" required maxLength={500} />
      </label>
      <button type="submit" className="btn small" disabled={busy}>
        Créer la tâche
      </button>
      <Feedback error={error} />
    </form>
  );
}
