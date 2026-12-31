"use client";

import { exerciseLabel, formatPrescription, isBodyweight, parseDecimal, TARGET_UNITS, type TargetUnit } from "@/domains/sport/exercises";
import { formatLoadValue, formatSet, formatVolume } from "@/domains/sport/performance";
import type { ExerciseBoard } from "@/domains/sport/sets";
import { formatDay } from "../format";
import Link from "../link";
import { ExerciseStar } from "./exercise-star";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Les séries d'une séance de salle (plan unique 41) : ce que la séance type
 * prévoyait, ce qui a été fait, la dernière fois et les records de chaque
 * exercice. Une série mal comptée se corrige ou ne compte plus ; les records
 * se recalculent à la lecture suivante.
 */
const AMOUNT_LABEL: Record<TargetUnit, string> = { reps: "Répétitions", seconds: "Secondes", meters: "Mètres" };

function setBody(data: FormData) {
  const load = parseDecimal(String(data.get("load") ?? ""));
  return {
    targetUnit: String(data.get("targetUnit") ?? "reps"),
    amount: Math.round(parseDecimal(String(data.get("amount") ?? "")) ?? -1),
    load,
    loadUnit: String(data.get("loadUnit") ?? "kg"),
  };
}

function SetFields({
  label,
  unit,
  amount,
  load,
  loadUnit,
  bodyweight,
}: {
  label: string;
  unit: TargetUnit;
  amount: string;
  load: string;
  loadUnit: "kg" | "lb";
  bodyweight: boolean;
}) {
  return (
    <div className="form-grid">
      <input type="hidden" name="targetUnit" value={unit} />
      <label className="field">
        <span>
          {AMOUNT_LABEL[unit]}
          <span className="sr"> {label}</span>
        </span>
        <input className="input" name="amount" inputMode="numeric" required defaultValue={amount} />
      </label>
      <label className="field">
        <span>
          {bodyweight ? "Lest" : "Charge"}
          <span className="sr"> {label}</span>
        </span>
        <input
          className="input"
          name="load"
          inputMode="decimal"
          defaultValue={load}
          placeholder={bodyweight ? "sans lest" : "sans charge"}
        />
      </label>
      <label className="field">
        <span>
          Unité<span className="sr"> {label}</span>
        </span>
        <select className="select" name="loadUnit" defaultValue={loadUnit}>
          <option value="kg">kg</option>
          <option value="lb">lb</option>
        </select>
      </label>
    </div>
  );
}

const text = (n: number | null) => (n === null ? "" : String(n).replace(".", ","));

function Summary({ board }: { board: ExerciseBoard }) {
  const bodyweight = isBodyweight(board.equipment);
  const { summary } = board;
  if (summary.sessions === 0)
    return (
      <p className="tiny soft">
        Pas encore de série valide pour cet exercice : la dernière fois et les records viendront avec les séances.
      </p>
    );
  const best = summary.repsAtLoad.slice(0, 3);
  return (
    <div className="tiny stack" style={{ gap: 2 }}>
      <p style={{ margin: 0 }}>
        <b>La dernière fois</b>{" "}
        {summary.last
          ? `(${formatDay(summary.last.day)}) : ${summary.last.sets.map((s) => formatSet(s, bodyweight)).join(" · ")}`
          : ": c'est la première séance de cet exercice."}
      </p>
      <p style={{ margin: 0 }}>
        <b>Charge maximale</b> :{" "}
        {summary.maxLoad
          ? `${formatLoadValue(summary.maxLoad.load, summary.maxLoad.loadUnit)} (${summary.maxLoad.targetUnit === "reps" ? `${summary.maxLoad.amount} rép.` : formatSet(summary.maxLoad, false)}, ${formatDay(summary.maxLoad.day)})`
          : bodyweight
            ? "sans lest jusqu'ici"
            : "aucune série chargée"}
      </p>
      {best.length > 0 && (
        <p style={{ margin: 0 }}>
          <b>Répétitions à charge égale</b> :{" "}
          {best
            .map(
              (r) =>
                `${r.load === null ? (bodyweight ? "poids du corps" : "sans charge") : formatLoadValue(r.load, r.loadUnit)} → ${r.reps}`,
            )
            .join(" · ")}
        </p>
      )}
      <p style={{ margin: 0 }}>
        <b>Meilleur volume</b> : {summary.bestVolume.map(formatVolume).join(" · ")}
      </p>
    </div>
  );
}

function ExerciseSets({ workoutId, board }: { workoutId: string; board: ExerciseBoard }) {
  const { busy, error, notice, run } = useAction();
  const label = exerciseLabel(board);
  const bodyweight = isBodyweight(board.equipment);
  const unit = board.sets.at(-1)?.targetUnit ?? board.planned?.targetUnit ?? "reps";
  // La charge proposée : la dernière de cette séance, sinon celle de la dernière fois, sinon celle du modèle.
  // Une fois une série notée, on repart d'elle ; avant, du conseil du jour (30/12/2026).
  const advice = board.advice;
  const reference = board.sets.at(-1) ?? (advice ? null : (board.summary.last?.sets.at(-1) ?? null));
  const load = reference ? text(reference.load) : text(advice ? advice.load : (board.planned?.load ?? null));
  const loadUnit = reference?.loadUnit ?? advice?.loadUnit ?? board.planned?.loadUnit ?? "kg";
  const amount = text(board.sets.at(-1)?.amount ?? advice?.amount ?? board.planned?.targetMin ?? null);
  const valid = board.sets.filter((x) => !x.invalid).length;
  // Un geste par série : tant que le conseil n'est pas rempli, un bouton note la série telle que conseillée.
  const quick = advice && advice.amount !== null && unit === "reps" && valid < advice.sets ? advice : null;
  return (
    <section className="set-exercise stack" aria-label={label}>
      <div className="row" style={{ alignItems: "center", flexWrap: "wrap" }}>
        <span className="cluster" style={{ gap: 4, flexWrap: "nowrap" }}>
          <ExerciseStar id={board.exerciseId} label={label} starred={board.starred} />
          <h3 style={{ margin: 0, fontSize: 15 }}>{label}</h3>
        </span>
        <Link className="tiny" href={`/sport/exercices/${board.exerciseId}`}>
          Suivi<span className="sr"> de {label}</span>
        </Link>
      </div>
      {board.planned && (
        <p className="tiny soft" style={{ margin: 0 }}>
          Prévu : {formatPrescription(board.planned)}
        </p>
      )}
      {board.supersetWith && (
        <p className="tiny" style={{ margin: 0 }}>
          <span aria-hidden="true">↔ </span>En superset avec <b>{board.supersetWith}</b> : enchaîne les deux, le repos vient après.
        </p>
      )}
      {advice && (
        <p className="tiny" role="note" style={{ margin: 0 }}>
          <b>Conseil du jour</b> : {advice.text}. <span className="soft">{advice.why}</span>
        </p>
      )}
      <Summary board={board} />
      {board.sets.length > 0 && (
        <ol className="list set-list" aria-label={`Séries de ${label}`}>
          {board.sets.map((s) => (
            <li key={s.id} className="stack" style={{ gap: 4 }}>
              <div className="row set-row" data-invalid={s.invalid}>
                <span className="set-value">
                  Série {s.setNumber} : {formatSet(s, bodyweight)}
                  {s.invalid && <span className="tiny muted"> (ne compte pas)</span>}
                </span>
                <button
                  type="button"
                  className="btn small"
                  disabled={busy}
                  onClick={() => void run(() => api(`/api/sport/series/${s.id}`, { method: "PUT", body: { invalid: !s.invalid } }))}
                >
                  {s.invalid ? "Compter à nouveau" : "Ne pas compter"}
                  <span className="sr">
                    {" "}
                    la série {s.setNumber} de {label}
                  </span>
                </button>
              </div>
              <details>
                <summary className="tiny">
                  Corriger
                  <span className="sr">
                    {" "}
                    la série {s.setNumber} de {label}
                  </span>
                </summary>
                <form
                  className="stack"
                  style={{ marginTop: 8 }}
                  onSubmit={submitHandler(async (data, form) => {
                    const details = form.closest("details");
                    const ok =
                      data.get("intent") === "retirer"
                        ? await run(() => api(`/api/sport/series/${s.id}`, { method: "DELETE" }), "Série retirée.")
                        : await run(() => api(`/api/sport/series/${s.id}`, { method: "PUT", body: setBody(data) }), "Série corrigée.");
                    if (ok && details) details.open = false;
                  })}
                >
                  <SetFields
                    label={`série ${s.setNumber} de ${label}`}
                    unit={s.targetUnit}
                    amount={String(s.amount)}
                    load={text(s.load)}
                    loadUnit={s.loadUnit}
                    bodyweight={bodyweight}
                  />
                  <div className="cluster">
                    <button type="submit" name="intent" value="corriger" className="btn small primary" disabled={busy}>
                      Enregistrer la correction
                    </button>
                    <button type="submit" name="intent" value="retirer" className="btn small danger" disabled={busy}>
                      Retirer la série
                    </button>
                  </div>
                </form>
              </details>
            </li>
          ))}
        </ol>
      )}
      {quick && (
        // Maquette du 30/12/2026 : une case par série prévue, déjà remplie avec le conseil. Un geste si tout
        // est comme prévu ; sinon Alex corrige le nombre ou le poids avant de cocher.
        <div className="stack" style={{ gap: 6 }}>
          <ol className="list set-list" aria-label={`Séries à faire de ${label}`}>
            {Array.from({ length: quick.sets - valid }, (_, k) => {
              const n = board.sets.length + 1 + k;
              return (
                <li key={n}>
                  <form
                    className="set-cell"
                    onSubmit={submitHandler(async (data) => {
                      await run(
                        () =>
                          api(`/api/sport/seances/${workoutId}/series`, {
                            body: { exerciseId: board.exerciseId, ...setBody(data), targetUnit: "reps", loadUnit: quick.loadUnit },
                          }),
                        "Série notée.",
                      );
                    })}
                  >
                    <span className="tiny muted set-cell-n">Série {n}</span>
                    <input
                      className="input"
                      name="amount"
                      inputMode="numeric"
                      required
                      defaultValue={String(quick.amount)}
                      aria-label={`Série ${n} de ${label} : nombre fait`}
                    />
                    <span aria-hidden="true">×</span>
                    <input
                      className="input"
                      name="load"
                      inputMode="decimal"
                      defaultValue={text(quick.load)}
                      placeholder={bodyweight ? "lest" : quick.loadUnit}
                      aria-label={`Série ${n} de ${label} : poids en ${quick.loadUnit}`}
                    />
                    <button type="submit" className="btn small primary set-cell-done" disabled={busy}>
                      <span aria-hidden="true">✓</span>
                      <span className="sr">
                        Série {n} faite ({label})
                      </span>
                    </button>
                  </form>
                </li>
              );
            })}
          </ol>
          <p className="tiny muted" style={{ margin: 0 }}>
            {valid} sur {quick.sets} · les cases sont remplies avec le conseil : change le nombre ou le poids si tu as fait autre chose.
          </p>
        </div>
      )}
      {quick ? (
        <details className="shop-more">
          <summary>
            Noter autrement<span className="sr"> une série de {label}</span>
            <span className="tiny muted"> (série en plus, autre unité)</span>
          </summary>
          <form
            // Une série de plus : les cases repartent de la dernière série notée, pas de ce qui y traînait.
            key={board.sets.length}
            className="stack"
            onSubmit={submitHandler(async (data) => {
              await run(
                () => api(`/api/sport/seances/${workoutId}/series`, { body: { exerciseId: board.exerciseId, ...setBody(data) } }),
                "Série notée.",
              );
            })}
          >
            <SetFields label={label} unit={unit} amount={amount} load={load} loadUnit={loadUnit} bodyweight={bodyweight} />
            <div>
              <button type="submit" className="btn small primary" disabled={busy}>
                Noter la série {board.sets.length + 1}
                <span className="sr"> de {label}</span>
              </button>
              <span className="tiny muted"> en {TARGET_UNITS[unit]}</span>
            </div>
          </form>
        </details>
      ) : (
        <form
          // Une série de plus : les cases repartent de la dernière série notée, pas de ce qui y traînait.
          key={board.sets.length}
          className="stack"
          onSubmit={submitHandler(async (data) => {
            await run(
              () => api(`/api/sport/seances/${workoutId}/series`, { body: { exerciseId: board.exerciseId, ...setBody(data) } }),
              "Série notée.",
            );
          })}
        >
          <SetFields label={label} unit={unit} amount={amount} load={load} loadUnit={loadUnit} bodyweight={bodyweight} />
          <div>
            <button type="submit" className="btn small primary" disabled={busy}>
              Noter la série {board.sets.length + 1}
              <span className="sr"> de {label}</span>
            </button>
            <span className="tiny muted"> en {TARGET_UNITS[unit]}</span>
          </div>
        </form>
      )}
      <Feedback error={error} notice={notice} />
    </section>
  );
}

export function WorkoutSets({
  workoutId,
  boards,
  library,
}: {
  workoutId: string;
  boards: ExerciseBoard[];
  library: { id: string; label: string }[];
}) {
  const { busy, error, run } = useAction();
  const others = library.filter((e) => !boards.some((b) => b.exerciseId === e.id));
  return (
    <div className="stack">
      {boards.length === 0 && (
        <p className="tiny soft">Aucun exercice prévu pour cette séance : ajoute ceux que tu fais, puis note chaque série.</p>
      )}
      {boards.map((b) => (
        <ExerciseSets key={b.exerciseId} workoutId={workoutId} board={b} />
      ))}
      {others.length > 0 && (
        <form
          className="cluster"
          onSubmit={submitHandler(async (data) => {
            const exerciseId = String(data.get("exerciseId") ?? "");
            const amount = Math.round(parseDecimal(String(data.get("amount") ?? "")) ?? -1);
            if (exerciseId)
              await run(() => api(`/api/sport/seances/${workoutId}/series`, { body: { exerciseId, amount } }), "Série notée.");
          })}
        >
          <label className="field">
            <span>Autre exercice</span>
            <select className="select" name="exerciseId" defaultValue="">
              <option value="">Choisir…</option>
              {others.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Répétitions de la 1re série</span>
            <input className="input" name="amount" inputMode="numeric" required />
          </label>
          <button type="submit" className="btn small" disabled={busy}>
            Ajouter à la séance
          </button>
        </form>
      )}
      <Feedback error={error} />
    </div>
  );
}
