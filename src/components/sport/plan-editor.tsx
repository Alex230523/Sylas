"use client";

import Link from "@/components/link";
import { exerciseLabel, formatPrescription, supersetPartner, type PrescribedExercise } from "@/domains/sport/exercises";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import type { ExerciseRow } from "./exercise-library";
import { RoutineExercisesEditor } from "./routine-exercises";

/**
 * Plan d'entraînement (lot 5) : la rotation des séances de salle, les jours
 * d'entraînement et la forme du jour, les compétences de calisthenics.
 */
export type RoutineRow = {
  id: string;
  name: string;
  content: string | null;
  lightContent: string | null;
  exercises: PrescribedExercise[];
};

function RoutineFields({ routine }: { routine?: RoutineRow }) {
  return (
    <>
      <label className="field">
        <span>Nom</span>
        <input className="input" name="name" required maxLength={80} defaultValue={routine?.name ?? ""} placeholder="A — Poussée" />
      </label>
      <label className="field">
        <span>Notes en texte libre (facultatif)</span>
        <textarea className="input textarea" name="content" maxLength={4000} defaultValue={routine?.content ?? ""} />
      </label>
      <label className="field">
        <span>Version allégée (facultatif)</span>
        <textarea className="input textarea" name="lightContent" maxLength={2000} defaultValue={routine?.lightContent ?? ""} />
      </label>
    </>
  );
}

const routineBody = (data: FormData) => ({
  name: String(data.get("name") ?? ""),
  content: String(data.get("content") ?? "") || null,
  lightContent: String(data.get("lightContent") ?? "") || null,
});

export function RoutineEditor({ routines, library }: { routines: RoutineRow[]; library: ExerciseRow[] }) {
  const { busy, error, notice, run } = useAction();
  return (
    <div className="stack">
      {routines.length > 0 && (
        <ol className="list" style={{ gap: 12 }}>
          {routines.map((r, i) => (
            <li key={r.id} className="stack" style={{ gap: 6 }}>
              <div className="row routine-head">
                <strong>
                  <span className="mono muted">{i + 1}. </span>
                  {r.name}
                </strong>
                <span className="cluster">
                  <button
                    type="button"
                    className="btn small"
                    disabled={busy || i === 0}
                    onClick={() => void run(() => api(`/api/sport/rotation/${r.id}/deplacer`, { body: { direction: "up" } }))}
                  >
                    Monter<span className="sr"> {r.name}</span>
                  </button>
                  <button
                    type="button"
                    className="btn small"
                    disabled={busy || i === routines.length - 1}
                    onClick={() => void run(() => api(`/api/sport/rotation/${r.id}/deplacer`, { body: { direction: "down" } }))}
                  >
                    Descendre<span className="sr"> {r.name}</span>
                  </button>
                  <button
                    type="button"
                    className="btn small"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        () => api(`/api/sport/rotation/${r.id}/dupliquer`, { method: "POST" }),
                        `« ${r.name} » dupliquée en fin de rotation.`,
                      )
                    }
                  >
                    Dupliquer<span className="sr"> {r.name}</span>
                  </button>
                </span>
              </div>
              {r.exercises.length > 0 && (
                <ol className="list tiny" aria-label={`Modèle de ${r.name}`} style={{ gap: 2 }}>
                  {r.exercises.map((e, j) => (
                    <li key={j}>
                      {supersetPartner(r.exercises, j) && (
                        <span className="tiny" title="En superset avec l'exercice précédent">
                          <span aria-hidden="true">↔ </span>
                          <span className="sr">En superset avec l&apos;exercice précédent : </span>
                        </span>
                      )}
                      <b>{exerciseLabel(e)}</b> <span className="soft">{formatPrescription(e)}</span>
                    </li>
                  ))}
                </ol>
              )}
              {r.content && <p className="prose tiny soft">{r.content}</p>}
              <p className="tiny" style={{ margin: 0 }}>
                <Link href={`/sport/planifier?section=salle&modele=${r.id}`}>
                  Planifier dans l&apos;agenda<span className="sr"> : {r.name}</span>
                </Link>
              </p>
              <RoutineExercisesEditor routineId={r.id} routineName={r.name} saved={r.exercises} library={library} />
              <details>
                <summary className="tiny">Modifier {r.name}</summary>
                <form
                  className="stack"
                  style={{ marginTop: 8 }}
                  onSubmit={submitHandler(async (data) => {
                    if (data.get("intent") === "retirer") {
                      if (!window.confirm(`Retirer « ${r.name} » de la rotation ?`)) return;
                      await run(() => api(`/api/sport/rotation/${r.id}`, { method: "DELETE" }));
                      return;
                    }
                    await run(() => api(`/api/sport/rotation/${r.id}`, { method: "PUT", body: routineBody(data) }), "Séance enregistrée.");
                  })}
                >
                  <RoutineFields routine={r} />
                  <div className="cluster">
                    <button type="submit" name="intent" value="enregistrer" className="btn small primary" disabled={busy}>
                      Enregistrer
                    </button>
                    <button type="submit" name="intent" value="retirer" className="btn small danger" disabled={busy}>
                      Retirer de la rotation
                    </button>
                  </div>
                </form>
              </details>
            </li>
          ))}
        </ol>
      )}
      <details open={routines.length === 0}>
        <summary className="tiny">Ajouter une séance à la rotation</summary>
        <form
          className="stack"
          style={{ marginTop: 8 }}
          onSubmit={submitHandler(async (data, form) => {
            const ok = await run(() => api("/api/sport/rotation", { body: routineBody(data) }), "Séance ajoutée à la rotation.");
            if (ok) form.reset();
          })}
        >
          <RoutineFields />
          <div>
            <button type="submit" className="btn primary" disabled={busy}>
              Ajouter à la rotation
            </button>
          </div>
        </form>
      </details>
      <Feedback error={error} notice={notice} />
    </div>
  );
}

const DAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];

export function TrainingSettings({
  weekdays,
  readinessEnabled,
  coachEnabled,
}: {
  weekdays: number[];
  readinessEnabled: boolean;
  coachEnabled: boolean;
}) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data) => {
        await run(
          () =>
            api("/api/sport/reglages", {
              method: "PUT",
              body: {
                trainingWeekdays: DAYS.map((_, i) => i + 1).filter((d) => data.get(`jour-${d}`) === "on"),
                readinessEnabled: data.get("readiness") === "on",
                coachEnabled: data.get("coach") === "on",
              },
            }),
          "Réglages enregistrés.",
        );
      })}
    >
      <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0, gap: 4 }}>
        <legend className="tiny muted">Jours d&apos;entraînement (vide : pas de jour fixe)</legend>
        <div className="cluster">
          {DAYS.map((day, i) => (
            <label key={day} className="toggle">
              <input type="checkbox" name={`jour-${i + 1}`} defaultChecked={weekdays.includes(i + 1)} /> {day}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="toggle">
        <input type="checkbox" name="readiness" defaultChecked={readinessEnabled} /> Proposer une version allégée après une mauvaise nuit
      </label>
      <label className="toggle">
        <input type="checkbox" name="coach" defaultChecked={coachEnabled} /> Proposer une semaine d&apos;entraînement (conseils calculés sur
        place, sans IA)
      </label>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          Enregistrer
        </button>
      </div>
    </form>
  );
}

export type SkillRow = {
  id: string;
  name: string;
  steps: string[];
  currentStep: number;
  notes: string | null;
  reached: Record<number, string>;
};

function SkillFields({ skill }: { skill?: SkillRow }) {
  return (
    <>
      <label className="field">
        <span>Compétence</span>
        <input className="input" name="name" required maxLength={80} defaultValue={skill?.name ?? ""} placeholder="Front lever" />
      </label>
      <label className="field">
        <span>Étapes, de la plus facile à la plus dure (une par ligne)</span>
        <textarea
          className="input textarea"
          name="steps"
          required
          maxLength={2000}
          defaultValue={skill?.steps.join("\n") ?? ""}
          placeholder={"Tuck\nAdvanced tuck\nStraddle\nFull"}
        />
      </label>
      <label className="field">
        <span>Notes</span>
        <input className="input" name="notes" maxLength={2000} defaultValue={skill?.notes ?? ""} />
      </label>
    </>
  );
}

const skillBody = (data: FormData) => ({
  name: String(data.get("name") ?? ""),
  steps: String(data.get("steps") ?? ""),
  notes: String(data.get("notes") ?? "") || null,
});

export function SkillsEditor({ skills }: { skills: SkillRow[] }) {
  const { busy, error, notice, run } = useAction();
  const setStep = (skill: SkillRow, step: number) =>
    run(() => api(`/api/sport/competences/${skill.id}/etape`, { method: "PUT", body: { step } }));
  return (
    <div className="stack">
      {skills.map((skill) => {
        const next = skill.steps[skill.currentStep + 1];
        return (
          <article key={skill.id} className="stack" style={{ gap: 6 }} aria-labelledby={`skill-${skill.id}`}>
            <div className="row" style={{ alignItems: "center" }}>
              <strong id={`skill-${skill.id}`}>{skill.name}</strong>
              <span className="mono tiny muted">
                {skill.currentStep + 1}/{skill.steps.length}
              </span>
            </div>
            <ol className="cluster" style={{ listStyle: "none", padding: 0, margin: 0, gap: 6 }}>
              {skill.steps.map((step, i) => (
                <li key={`${skill.id}-${i}`} className="chip" data-done={i <= skill.currentStep ? "" : undefined}>
                  {i <= skill.currentStep ? "✓ " : ""}
                  {step}
                  {skill.reached[i] && <span className="sr"> (franchie le {skill.reached[i]})</span>}
                </li>
              ))}
            </ol>
            <div className="cluster">
              {next && (
                <button
                  type="button"
                  className="btn small primary"
                  disabled={busy}
                  onClick={() => void setStep(skill, skill.currentStep + 1)}
                >
                  « {next} » maîtrisé<span className="sr"> ({skill.name})</span>
                </button>
              )}
              {skill.currentStep >= 0 && (
                <button type="button" className="btn small" disabled={busy} onClick={() => void setStep(skill, skill.currentStep - 1)}>
                  Revenir d&apos;une étape<span className="sr"> ({skill.name})</span>
                </button>
              )}
            </div>
            <details>
              <summary className="tiny">Modifier {skill.name}</summary>
              <form
                className="stack"
                style={{ marginTop: 8 }}
                onSubmit={submitHandler(async (data) => {
                  if (data.get("intent") === "retirer") {
                    if (!window.confirm(`Retirer « ${skill.name} » ?`)) return;
                    await run(() => api(`/api/sport/competences/${skill.id}`, { method: "DELETE" }));
                    return;
                  }
                  await run(
                    () => api(`/api/sport/competences/${skill.id}`, { method: "PUT", body: skillBody(data) }),
                    "Compétence enregistrée.",
                  );
                })}
              >
                <SkillFields skill={skill} />
                <div className="cluster">
                  <button type="submit" name="intent" value="enregistrer" className="btn small primary" disabled={busy}>
                    Enregistrer
                  </button>
                  <button type="submit" name="intent" value="retirer" className="btn small danger" disabled={busy}>
                    Retirer
                  </button>
                </div>
              </form>
            </details>
          </article>
        );
      })}
      <details open={skills.length === 0}>
        <summary className="tiny">Ajouter une compétence</summary>
        <form
          className="stack"
          style={{ marginTop: 8 }}
          onSubmit={submitHandler(async (data, form) => {
            const ok = await run(() => api("/api/sport/competences", { body: skillBody(data) }), "Compétence ajoutée.");
            if (ok) form.reset();
          })}
        >
          <SkillFields />
          <div>
            <button type="submit" className="btn primary" disabled={busy}>
              Ajouter la compétence
            </button>
          </div>
        </form>
      </details>
      <Feedback error={error} notice={notice} />
    </div>
  );
}
