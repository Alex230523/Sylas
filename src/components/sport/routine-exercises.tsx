"use client";

import { useEffect, useState } from "react";
import {
  EQUIPMENT,
  TARGET_UNITS,
  TARGET_UNIT_IDS,
  exerciseLabel,
  isBodyweight,
  parseDecimal,
  type PrescribedExercise,
  type TargetUnit,
} from "@/domains/sport/exercises";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import type { ExerciseRow } from "./exercise-library";

/**
 * Les exercices d'une séance type (plan unique 40) : séries, cible, charge,
 * repos, consignes, dans l'ordre. C'est le modèle : l'enregistrer ne touche
 * aucune séance déjà faite.
 *
 * Ce qui est saisi et pas encore enregistré est gardé sur l'appareil : une
 * modification commencée sur le téléphone entre deux séries, interrompue par
 * un appel ou un écran qui se verrouille, se reprend telle quelle.
 */
type Line = {
  key: string;
  exerciseId: string;
  sets: string;
  targetUnit: TargetUnit;
  targetMin: string;
  targetMax: string;
  load: string;
  loadUnit: "kg" | "lb";
  rest: string;
  instructions: string;
  superset: boolean;
};

const text = (n: number | null) => (n === null ? "" : String(n).replace(".", ","));
let counter = 0;
const nextKey = () => `l${++counter}`;

function toLines(exercises: readonly PrescribedExercise[]): Line[] {
  return exercises.map((e) => ({
    key: nextKey(),
    exerciseId: e.exerciseId,
    sets: String(e.sets),
    targetUnit: e.targetUnit,
    targetMin: text(e.targetMin),
    targetMax: text(e.targetMax),
    load: text(e.load),
    loadUnit: e.loadUnit,
    rest: e.restSeconds === null ? "" : String(e.restSeconds),
    instructions: e.instructions ?? "",
    superset: e.supersetWithPrevious ?? false,
  }));
}

const integer = (value: string) => {
  const n = parseDecimal(value);
  return n === null ? null : Math.round(n);
};

function toBody(lines: readonly Line[]) {
  return {
    exercises: lines.map((l, i) => ({
      exerciseId: l.exerciseId,
      sets: integer(l.sets) ?? 0,
      targetUnit: l.targetUnit,
      targetMin: integer(l.targetMin),
      targetMax: integer(l.targetMax),
      load: parseDecimal(l.load),
      loadUnit: l.loadUnit,
      restSeconds: integer(l.rest),
      instructions: l.instructions.trim() || null,
      // La première ligne n'a pas de précédent.
      supersetWithPrevious: i > 0 && l.superset,
    })),
  };
}

/** Ce qui compte pour comparer un brouillon à la version enregistrée (sans les clés d'affichage). */
const fingerprint = (lines: readonly Line[]) => JSON.stringify(lines.map(({ key: _key, ...rest }) => rest));

const draftKey = (routineId: string) => `sylas:seance-type:${routineId}`;

function readDraft(routineId: string): Line[] | null {
  try {
    const raw = window.localStorage.getItem(draftKey(routineId));
    if (!raw) return null;
    const lines = JSON.parse(raw) as Omit<Line, "key">[];
    return Array.isArray(lines) ? lines.map((l) => ({ ...l, key: nextKey() })) : null;
  } catch {
    return null;
  }
}

function writeDraft(routineId: string, lines: readonly Line[] | null) {
  try {
    if (lines) window.localStorage.setItem(draftKey(routineId), JSON.stringify(lines.map(({ key: _key, ...rest }) => rest)));
    else window.localStorage.removeItem(draftKey(routineId));
  } catch {
    // Stockage indisponible (navigation privée) : pas de reprise, l'enregistrement marche quand même.
  }
}

export function RoutineExercisesEditor({
  routineId,
  routineName,
  saved,
  library,
}: {
  routineId: string;
  routineName: string;
  saved: PrescribedExercise[];
  library: ExerciseRow[];
}) {
  const { busy, error, notice, run } = useAction();
  const [lines, setLines] = useState<Line[]>(() => toLines(saved));
  const [restored, setRestored] = useState(false);
  const savedPrint = fingerprint(toLines(saved));

  // Après l'hydratation seulement : le serveur ne connaît pas le brouillon de l'appareil.
  useEffect(() => {
    const draft = readDraft(routineId);
    if (draft && fingerprint(draft) !== savedPrint) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- le brouillon n'existe que sur l'appareil : lu après l'hydratation
      setLines(draft);
      setRestored(true);
    } else if (draft) writeDraft(routineId, null);
    // Une seule fois par séance type : relire à chaque rendu écraserait la saisie en cours.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routineId]);

  const change = (next: Line[]) => {
    setLines(next);
    writeDraft(routineId, fingerprint(next) === savedPrint ? null : next);
  };
  const update = (key: string, patch: Partial<Line>) => change(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const move = (index: number, by: -1 | 1) => {
    const next = [...lines];
    [next[index], next[index + by]] = [next[index + by]!, next[index]!];
    change(next);
  };
  const byId = new Map(library.map((e) => [e.id, e]));
  const dirty = fingerprint(lines) !== savedPrint;

  return (
    <details open={restored || undefined} className="stack">
      <summary className="tiny">
        Exercices de {routineName}
        {dirty && <span className="muted"> · pas encore enregistrés</span>}
      </summary>
      <div className="stack" style={{ marginTop: 8 }}>
        {restored && dirty && (
          <p className="tiny" role="status">
            Brouillon repris sur cet appareil : il n&apos;est pas encore enregistré.{" "}
            <button
              type="button"
              className="btn small"
              onClick={() => {
                writeDraft(routineId, null);
                setLines(toLines(saved));
                setRestored(false);
              }}
            >
              Revenir à la version enregistrée
            </button>
          </p>
        )}
        {library.length === 0 ? (
          <p className="tiny soft">
            Ajoute d&apos;abord des exercices dans la <a href="#bibliotheque">bibliothèque</a>.
          </p>
        ) : (
          <>
            <ol className="prescription-list" aria-label={`Exercices de ${routineName}`}>
              {lines.map((l, i) => {
                const exercise = byId.get(l.exerciseId);
                const bodyweight = exercise ? isBodyweight(exercise.equipment) : false;
                const label = exercise ? exerciseLabel(exercise) : `exercice ${i + 1}`;
                return (
                  <li key={l.key} className="prescription-item stack">
                    <div className="form-grid">
                      <label className="field">
                        <span>Exercice {i + 1}</span>
                        <select className="select" value={l.exerciseId} onChange={(e) => update(l.key, { exerciseId: e.target.value })}>
                          {!exercise && <option value={l.exerciseId}>(retiré de la bibliothèque)</option>}
                          {library.map((e) => (
                            <option key={e.id} value={e.id}>
                              {e.starred ? "★ " : ""}
                              {exerciseLabel(e)} — {EQUIPMENT[e.equipment]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="field">
                        <span>Séries</span>
                        <input
                          className="input"
                          inputMode="numeric"
                          required
                          value={l.sets}
                          onChange={(e) => update(l.key, { sets: e.target.value })}
                        />
                      </label>
                      <label className="field">
                        <span>Cible en</span>
                        <select
                          className="select"
                          value={l.targetUnit}
                          onChange={(e) => update(l.key, { targetUnit: e.target.value as TargetUnit })}
                        >
                          {TARGET_UNIT_IDS.map((u) => (
                            <option key={u} value={u}>
                              {TARGET_UNITS[u]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="field">
                        <span>De</span>
                        <input
                          className="input"
                          inputMode="numeric"
                          value={l.targetMin}
                          onChange={(e) => update(l.key, { targetMin: e.target.value })}
                        />
                      </label>
                      <label className="field">
                        <span>À (facultatif)</span>
                        <input
                          className="input"
                          inputMode="numeric"
                          value={l.targetMax}
                          onChange={(e) => update(l.key, { targetMax: e.target.value })}
                        />
                      </label>
                      <label className="field">
                        <span>{bodyweight ? "Lest (facultatif)" : "Charge"}</span>
                        <input
                          className="input"
                          inputMode="decimal"
                          value={l.load}
                          placeholder={bodyweight ? "sans lest" : "62,5"}
                          onChange={(e) => update(l.key, { load: e.target.value })}
                        />
                      </label>
                      <label className="field">
                        <span>Unité</span>
                        <select
                          className="select"
                          value={l.loadUnit}
                          onChange={(e) => update(l.key, { loadUnit: e.target.value as "kg" | "lb" })}
                        >
                          <option value="kg">kg</option>
                          <option value="lb">lb</option>
                        </select>
                      </label>
                      <label className="field">
                        <span>Repos (secondes)</span>
                        <input
                          className="input"
                          inputMode="numeric"
                          value={l.rest}
                          onChange={(e) => update(l.key, { rest: e.target.value })}
                        />
                      </label>
                    </div>
                    <label className="field">
                      <span>Consignes (facultatif)</span>
                      <input
                        className="input"
                        maxLength={500}
                        value={l.instructions}
                        onChange={(e) => update(l.key, { instructions: e.target.value })}
                      />
                    </label>
                    {i > 0 && (
                      <label className="toggle" style={{ minHeight: 44 }}>
                        <input type="checkbox" checked={l.superset} onChange={(e) => update(l.key, { superset: e.target.checked })} />{" "}
                        <span>
                          En superset avec l&apos;exercice précédent<span className="sr"> ({label})</span>
                        </span>
                      </label>
                    )}
                    <div className="cluster">
                      <button type="button" className="btn small" disabled={i === 0} onClick={() => move(i, -1)}>
                        Monter<span className="sr"> {label}</span>
                      </button>
                      <button type="button" className="btn small" disabled={i === lines.length - 1} onClick={() => move(i, 1)}>
                        Descendre<span className="sr"> {label}</span>
                      </button>
                      <button type="button" className="btn small danger" onClick={() => change(lines.filter((x) => x.key !== l.key))}>
                        Enlever<span className="sr"> {label}</span>
                      </button>
                    </div>
                  </li>
                );
              })}
            </ol>
            <div className="cluster">
              <button
                type="button"
                className="btn small"
                onClick={() =>
                  change([
                    ...lines,
                    {
                      key: nextKey(),
                      exerciseId: library[0]!.id,
                      sets: "3",
                      targetUnit: "reps",
                      targetMin: "",
                      targetMax: "",
                      load: "",
                      loadUnit: lines.at(-1)?.loadUnit ?? "kg",
                      rest: "",
                      instructions: "",
                      superset: false,
                    },
                  ])
                }
              >
                Ajouter un exercice<span className="sr"> à {routineName}</span>
              </button>
              <button
                type="button"
                className="btn small primary"
                disabled={busy || !dirty}
                onClick={async () => {
                  const ok = await run(
                    () => api(`/api/sport/rotation/${routineId}/exercices`, { method: "PUT", body: toBody(lines) }),
                    "Exercices enregistrés. Les séances déjà faites ne changent pas.",
                  );
                  if (ok) {
                    writeDraft(routineId, null);
                    setRestored(false);
                  }
                }}
              >
                Enregistrer les exercices<span className="sr"> de {routineName}</span>
              </button>
            </div>
          </>
        )}
        <Feedback error={error} notice={notice} />
      </div>
    </details>
  );
}
