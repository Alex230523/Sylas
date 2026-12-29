"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { parseRaceTime } from "@/domains/sport/progress";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Fiche d'un objectif sportif (plan unique 43) : le modifier, gérer ses
 * étapes, confirmer le résultat d'une course et choisir de l'inscrire au
 * Hall of Fame. Chaque geste passe par l'API ; la page se relit ensuite.
 */

const decimal = (value: FormDataEntryValue | null): number | null => {
  const text = String(value ?? "")
    .trim()
    .replace(",", ".");
  return text ? Number(text) : null;
};

export type GoalEditValues = {
  id: string;
  kind: "volume" | "race";
  title: string;
  eventName: string | null;
  raceOn: string | null;
  distanceKm: number | null;
  targetMinutes: number | null;
  confirmed: boolean;
};

export function GoalEditForm({ goal }: { goal: GoalEditValues }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data) => {
        const body: Record<string, unknown> = { title: String(data.get("title") ?? "") };
        if (goal.kind === "race") {
          body.eventName = String(data.get("eventName") ?? "") || null;
          // Envoyé seulement s'il a changé : une cible donnée en allure (52 min 10 s) garde ses secondes.
          const minutes = data.get("targetMinutes") ? Number(data.get("targetMinutes")) : null;
          if (minutes !== goal.targetMinutes) body.targetMinutes = minutes;
          // Un résultat confirmé fige le jour et la distance : ne pas les renvoyer.
          if (!goal.confirmed) {
            body.raceOn = String(data.get("raceOn") ?? "");
            body.distanceKm = decimal(data.get("distanceKm"));
          }
        }
        await run(() => api(`/api/sport/objectifs/${goal.id}`, { method: "PATCH", body }), "Objectif enregistré.");
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Objectif</span>
          <input className="input" name="title" required maxLength={120} defaultValue={goal.title} />
        </label>
        {goal.kind === "race" && (
          <>
            <label className="field">
              <span>Épreuve (facultatif)</span>
              <input className="input" name="eventName" maxLength={120} defaultValue={goal.eventName ?? ""} />
            </label>
            <label className="field">
              <span>Jour de la course</span>
              <input className="input mono" type="date" name="raceOn" required defaultValue={goal.raceOn ?? ""} disabled={goal.confirmed} />
            </label>
            <label className="field">
              <span>Distance (km)</span>
              <input
                className="input mono"
                name="distanceKm"
                inputMode="decimal"
                required
                defaultValue={goal.distanceKm !== null ? String(goal.distanceKm).replace(".", ",") : ""}
                disabled={goal.confirmed}
              />
            </label>
            <label className="field">
              <span>Temps visé (min, facultatif)</span>
              <input
                className="input mono"
                name="targetMinutes"
                type="number"
                min={1}
                max={10080}
                defaultValue={goal.targetMinutes ?? ""}
              />
            </label>
          </>
        )}
      </div>
      {goal.confirmed && <p className="tiny soft">Résultat confirmé : le jour et la distance ne changent plus.</p>}
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn" disabled={busy}>
          Enregistrer
        </button>
      </div>
    </form>
  );
}

export type StepView = {
  id: string;
  label: string;
  dueOn: string | null;
  distanceM: number | null;
  doneOn: string | null;
};

const stepBody = (s: StepView) => ({ label: s.label, dueOn: s.dueOn, distanceKm: s.distanceM ? s.distanceM / 1000 : null });

/** Cocher une étape à la main, ou la décocher. */
export function StepToggle({ goalId, step, reached }: { goalId: string; step: StepView; reached: boolean }) {
  const { busy, error, run } = useAction();
  // Une étape atteinte par une séance ne se décoche pas : seule la coche manuelle se retire.
  if (reached && !step.doneOn) return null;
  return (
    <span className="cluster">
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() =>
          void run(() => api(`/api/sport/objectifs/${goalId}/etapes/${step.id}`, { method: "PATCH", body: { done: !step.doneOn } }))
        }
      >
        {step.doneOn ? "Décocher" : "Cocher"}
        <span className="sr"> « {step.label} »</span>
      </button>
      <Feedback error={error} />
    </span>
  );
}

/** Ajouter une étape, ou en retirer une : la liste entière part, les coches manuelles restent. */
export function StepsEditor({ goalId, steps }: { goalId: string; steps: StepView[] }) {
  const { busy, error, notice, run } = useAction();
  const [round, setRound] = useState(0);
  const save = (next: StepView[], message: string) =>
    run(() => api(`/api/sport/objectifs/${goalId}`, { method: "PATCH", body: { steps: next.map(stepBody) } }), message);
  return (
    <div className="stack">
      {steps.length > 0 && (
        <ul className="list" style={{ gap: 4 }}>
          {steps.map((s) => (
            <li key={s.id} className="row tiny">
              <span>{s.label}</span>
              <button
                type="button"
                className="btn small danger"
                disabled={busy}
                onClick={() =>
                  void save(
                    steps.filter((x) => x.id !== s.id),
                    "Étape retirée.",
                  )
                }
              >
                Retirer<span className="sr"> l&apos;étape « {s.label} »</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        key={round}
        className="stack"
        onSubmit={submitHandler(async (data) => {
          const step: StepView = {
            id: "",
            label: String(data.get("label") ?? ""),
            dueOn: String(data.get("dueOn") ?? "") || null,
            distanceM: decimal(data.get("distanceKm")) !== null ? Math.round(decimal(data.get("distanceKm"))! * 1000) : null,
            doneOn: null,
          };
          if (await save([...steps, step], "Étape ajoutée.")) setRound((r) => r + 1);
        })}
      >
        <div className="form-grid">
          <label className="field">
            <span>Étape</span>
            <input className="input" name="label" required maxLength={120} placeholder="Première sortie de 15 km" />
          </label>
          <label className="field">
            <span>Pour le (facultatif)</span>
            <input className="input mono" type="date" name="dueOn" />
          </label>
          <label className="field">
            <span>Distance (km, facultatif)</span>
            <input className="input mono" name="distanceKm" inputMode="decimal" placeholder="15" />
          </label>
        </div>
        <Feedback error={error} notice={notice} />
        <div>
          <button type="submit" className="btn small" disabled={busy || steps.length >= 20}>
            Ajouter l&apos;étape
          </button>
        </div>
      </form>
    </div>
  );
}

/** « 1:58:30 » : l'écriture d'un chrono, que `parseRaceTime` relit. */
const clock = (seconds: number) =>
  [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), seconds % 60]
    .map((n, i) => (i ? String(n).padStart(2, "0") : n))
    .join(":");

/** Confirmer le résultat : le temps officiel, ou celui de la séance trouvée. */
export function ConfirmResultForm({ goalId, suggested, confirmed }: { goalId: string; suggested: number | null; confirmed: boolean }) {
  const { busy, error, notice, run } = useAction();
  const [invalid, setInvalid] = useState("");
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data) => {
        const text = String(data.get("time") ?? "");
        const seconds = parseRaceTime(text);
        if (text.trim() && !seconds) {
          setInvalid("Temps non compris : écris par exemple 1:45:12 ou 52:03.");
          return;
        }
        setInvalid("");
        await run(
          () => api(`/api/sport/objectifs/${goalId}/resultat`, { body: { seconds } }),
          confirmed ? "Temps corrigé." : "Résultat confirmé.",
        );
      })}
    >
      <label className="field" style={{ maxWidth: 260 }}>
        <span>Temps officiel</span>
        <input
          className="input mono"
          name="time"
          inputMode="numeric"
          placeholder="1:45:12"
          defaultValue={suggested ? clock(suggested) : ""}
          aria-describedby="temps-aide"
          required={!suggested}
        />
      </label>
      <p id="temps-aide" className="tiny soft">
        Heures:minutes:secondes. {suggested ? "Laisse le temps de la séance si c'est le bon." : "Aucune séance trouvée : écris ton temps."}
      </p>
      <Feedback error={invalid || error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          {confirmed ? "Corriger le temps" : "Confirmer le résultat"}
        </button>
      </div>
    </form>
  );
}

/** L'option Hall of Fame : non par défaut. La cocher inscrit un résultat déjà acquis, une seule fois. */
export function HallOfFameOption({ goalId, on, kind }: { goalId: string; on: boolean; kind: "volume" | "race" }) {
  const { busy, error, notice, run } = useAction();
  // Coché tout de suite, sans attendre la relecture de la page ; remis en place si l'envoi échoue.
  // La page passe `key` = la valeur enregistrée : la case repart de la base après chaque relecture.
  const [checked, setChecked] = useState(on);
  return (
    <div className="stack" style={{ gap: 4 }}>
      <label className="toggle">
        <input
          type="checkbox"
          checked={checked}
          disabled={busy}
          onChange={async (event) => {
            const next = event.target.checked;
            setChecked(next);
            const ok = await run(
              () => api(`/api/sport/objectifs/${goalId}`, { method: "PATCH", body: { hallOfFame: next } }),
              next ? "Option activée." : "Option désactivée : un trophée déjà gagné reste au Hall of Fame.",
            );
            if (!ok) setChecked(!next);
          }}
        />{" "}
        {kind === "race" ? "Inscrire le résultat confirmé au Hall of Fame" : "Inscrire l'objectif atteint au Hall of Fame"}
      </label>
      <Feedback error={error} notice={notice} />
    </div>
  );
}

/** Retirer l'objectif depuis sa fiche : on revient ensuite aux progrès. */
export function RemoveGoalButton({ goalId, title }: { goalId: string; title: string }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  return (
    <span className="cluster">
      <button
        type="button"
        className="btn small danger"
        disabled={busy}
        onClick={async () => {
          if (!window.confirm(`Retirer l'objectif « ${title} » ?`)) return;
          if (await run(() => api(`/api/sport/objectifs/${goalId}`, { method: "DELETE" }), "", { refresh: false })) {
            router.push("/sport/progres#objectifs");
          }
        }}
      >
        Retirer l&apos;objectif
      </button>
      <Feedback error={error} />
    </span>
  );
}
