"use client";

import {
  EQUIPMENT,
  EQUIPMENT_IDS,
  MUSCLES,
  MUSCLE_IDS,
  exerciseLabel,
  parseDecimal,
  type ExerciseEquipment,
  type Muscle,
} from "@/domains/sport/exercises";
import { submitHandler } from "../forms";
import Link from "../link";
import { ExerciseStar } from "./exercise-star";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Bibliothèque d'exercices (plan unique 40) : nom, variante, équipement,
 * muscles principaux et secondaires, consignes. Les séances types piochent
 * dedans ; modifier un exercice ne change aucune séance déjà faite.
 */
export type ExerciseRow = {
  id: string;
  name: string;
  variant: string | null;
  equipment: ExerciseEquipment;
  primaryMuscles: Muscle[];
  secondaryMuscles: Muscle[];
  instructions: string | null;
  starred: boolean;
  loadStep: number | null;
  usedBy: number;
};

function MuscleChoice({ legend, name, selected }: { legend: string; name: string; selected: readonly Muscle[] }) {
  return (
    <fieldset className="muscle-choice">
      <legend>{legend}</legend>
      <div className="muscle-grid">
        {MUSCLE_IDS.map((m) => (
          <label key={m} className="toggle">
            <input type="checkbox" name={name} value={m} defaultChecked={selected.includes(m)} />
            <span>{MUSCLES[m]}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function ExerciseFields({ exercise }: { exercise?: ExerciseRow }) {
  return (
    <>
      <div className="form-grid">
        <label className="field">
          <span>Nom</span>
          <input className="input" name="name" required maxLength={80} defaultValue={exercise?.name ?? ""} placeholder="Développé couché" />
        </label>
        <label className="field">
          <span>Variante (facultatif)</span>
          <input className="input" name="variant" maxLength={80} defaultValue={exercise?.variant ?? ""} placeholder="prise serrée" />
        </label>
        <label className="field">
          <span>Équipement</span>
          <select className="select" name="equipment" defaultValue={exercise?.equipment ?? "bodyweight"}>
            {EQUIPMENT_IDS.map((e) => (
              <option key={e} value={e}>
                {EQUIPMENT[e]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="field">
        <span>Palier de progression (facultatif)</span>
        <input
          className="input"
          name="loadStep"
          inputMode="decimal"
          defaultValue={exercise?.loadStep == null ? "" : String(exercise.loadStep).replace(".", ",")}
          placeholder="2,5"
        />
        <span className="tiny soft">De combien monter la charge après deux séances réussies. Vide : 2,5 kg (ou 5 lb).</span>
      </label>
      <MuscleChoice legend="Muscles principaux" name="primaryMuscles" selected={exercise?.primaryMuscles ?? []} />
      <MuscleChoice legend="Muscles secondaires (facultatif)" name="secondaryMuscles" selected={exercise?.secondaryMuscles ?? []} />
      <label className="field">
        <span>Consignes (facultatif)</span>
        <textarea className="input textarea" name="instructions" maxLength={1000} defaultValue={exercise?.instructions ?? ""} />
      </label>
    </>
  );
}

const exerciseBody = (data: FormData) => ({
  name: String(data.get("name") ?? ""),
  variant: String(data.get("variant") ?? "") || null,
  equipment: String(data.get("equipment") ?? "bodyweight"),
  primaryMuscles: data.getAll("primaryMuscles").map(String),
  secondaryMuscles: data.getAll("secondaryMuscles").map(String),
  instructions: String(data.get("instructions") ?? "") || null,
  loadStep: parseDecimal(String(data.get("loadStep") ?? "")),
});

function muscleList(muscles: readonly Muscle[]): string {
  return muscles.map((m) => MUSCLES[m]).join(", ");
}

export function ExerciseLibrary({ exercises }: { exercises: ExerciseRow[] }) {
  const { busy, error, notice, run } = useAction();
  return (
    <div className="stack">
      {exercises.length === 0 ? (
        <p className="tiny soft">
          La bibliothèque est vide. Ajoute les exercices que tu fais en salle : ils se choisissent ensuite dans chaque séance type.
        </p>
      ) : (
        <>
          <p className="tiny soft" style={{ margin: 0 }}>
            L&apos;étoile marque les exercices que tu connais : ils passent en premier ici et dans les listes où tu choisis un exercice.
          </p>
          <ul className="list exercise-list">
            {exercises.map((e) => (
              <li key={e.id} className="stack" style={{ gap: 4 }}>
                <div className="row" style={{ alignItems: "center" }}>
                  <span className="cluster" style={{ gap: 4, flexWrap: "nowrap" }}>
                    <ExerciseStar id={e.id} label={exerciseLabel(e)} starred={e.starred} />
                    <strong>
                      <Link href={`/sport/exercices/${e.id}`}>{exerciseLabel(e)}</Link>
                    </strong>
                  </span>
                  <span className="tiny muted">
                    {EQUIPMENT[e.equipment]}
                    {e.usedBy > 0 && ` · dans ${e.usedBy} séance${e.usedBy > 1 ? "s" : ""} type${e.usedBy > 1 ? "s" : ""}`}
                  </span>
                </div>
                <p className="tiny soft" style={{ margin: 0 }}>
                  {muscleList(e.primaryMuscles)}
                  {e.secondaryMuscles.length > 0 && <span className="muted"> · secondaires : {muscleList(e.secondaryMuscles)}</span>}
                </p>
                <details>
                  <summary className="tiny">Modifier {exerciseLabel(e)}</summary>
                  <form
                    className="stack"
                    style={{ marginTop: 8 }}
                    onSubmit={submitHandler(async (data) => {
                      if (data.get("intent") === "retirer") {
                        if (!window.confirm(`Retirer « ${exerciseLabel(e)} » de la bibliothèque ?`)) return;
                        await run(() => api(`/api/sport/exercices/${e.id}`, { method: "DELETE" }), "Exercice retiré.");
                        return;
                      }
                      await run(
                        () => api(`/api/sport/exercices/${e.id}`, { method: "PUT", body: exerciseBody(data) }),
                        "Exercice enregistré.",
                      );
                    })}
                  >
                    <ExerciseFields exercise={e} />
                    <p className="tiny soft" style={{ margin: 0 }}>
                      Les séances déjà faites gardent l&apos;exercice tel qu&apos;il était ce jour-là.
                    </p>
                    <div className="cluster">
                      <button type="submit" name="intent" value="enregistrer" className="btn small primary" disabled={busy}>
                        Enregistrer
                      </button>
                      <button type="submit" name="intent" value="retirer" className="btn small danger" disabled={busy}>
                        Retirer de la bibliothèque
                      </button>
                    </div>
                  </form>
                </details>
              </li>
            ))}
          </ul>
        </>
      )}
      <details open={exercises.length === 0}>
        <summary className="tiny">Ajouter un exercice</summary>
        <form
          className="stack"
          style={{ marginTop: 8 }}
          onSubmit={submitHandler(async (data, form) => {
            const ok = await run(() => api("/api/sport/exercices", { body: exerciseBody(data) }), "Exercice ajouté à la bibliothèque.");
            if (ok) form.reset();
          })}
        >
          <ExerciseFields />
          <div>
            <button type="submit" className="btn primary" disabled={busy}>
              Ajouter à la bibliothèque
            </button>
          </div>
        </form>
      </details>
      <Feedback error={error} notice={notice} />
    </div>
  );
}
