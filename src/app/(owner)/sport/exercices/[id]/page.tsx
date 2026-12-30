import { notFound } from "next/navigation";
import Link from "@/components/link";
import { formatDay } from "@/components/format";
import { Empty, Panel } from "@/components/hud";
import { ExerciseStar } from "@/components/sport/exercise-star";
import { exerciseProgress, PROGRESS_SESSIONS, type ExerciseSession } from "@/domains/sport/exercise-progress";
import { EQUIPMENT, exerciseLabel } from "@/domains/sport/exercises";
import { DEFAULT_STEP } from "@/domains/sport/progression";
import { READINESS_LABELS } from "@/domains/sport/readiness";
import { getReadiness } from "@/domains/sport/readiness-store";
import { rotationState } from "@/domains/sport/workouts";
import { localDate } from "@/lib/time";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Sport — suivi d'un exercice" };

const number = (n: number) => n.toLocaleString("fr-BE", { maximumFractionDigits: 2 });
const shortDay = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

/** Barres des charges de travail, la plus ancienne à gauche ; le conseil en pointillé à droite. Dessin fixe, valeurs écrites. */
function LoadChart({ sessions, next, unit }: { sessions: ExerciseSession[]; next: number | null; unit: string }) {
  const bars = sessions.filter((s) => s.load !== null);
  const top = Math.max(...bars.map((s) => s.load!), next ?? 0);
  const slots = bars.length + (next === null ? 0 : 1);
  const slot = 560 / Math.max(slots, 1);
  const width = Math.min(44, slot - 10);
  const height = (value: number) => Math.max(6, (value / top) * 96);
  const summary = `Charge de travail des ${bars.length} dernières séances : ${bars.map((s) => `${number(s.load!)} ${unit}`).join(", ")}${
    next === null ? "" : `, puis ${number(next)} ${unit} conseillés`
  }`;
  return (
    <svg className="load-chart" viewBox="0 0 580 160" role="img" aria-label={summary} focusable="false">
      <line className="load-chart-base" x1={10} y1={130} x2={570} y2={130} />
      {bars.map((s, i) => {
        const x = 10 + i * slot + (slot - width) / 2;
        const h = height(s.load!);
        return (
          <g key={s.workoutId}>
            <rect className="load-chart-bar" x={x} y={130 - h} width={width} height={h} rx={5} />
            <text className="load-chart-value" x={x + width / 2} y={122 - h} textAnchor="middle">
              {number(s.load!)}
            </text>
            <text className="load-chart-day" x={x + width / 2} y={148} textAnchor="middle">
              {shortDay(s.day)}
            </text>
          </g>
        );
      })}
      {next !== null && (
        <g>
          <rect
            className="load-chart-next"
            x={10 + bars.length * slot + (slot - width) / 2}
            y={130 - height(next)}
            width={width}
            height={height(next)}
            rx={5}
          />
          <text className="load-chart-value" x={10 + bars.length * slot + slot / 2} y={122 - height(next)} textAnchor="middle">
            {number(next)}
          </text>
          <text className="load-chart-day" x={10 + bars.length * slot + slot / 2} y={148} textAnchor="middle">
            conseil
          </text>
        </g>
      )}
    </svg>
  );
}

/**
 * Suivi d'un exercice (30/12/2026) : le conseil pour la prochaine fois, les charges des dernières
 * séances, et la règle écrite en clair. La forme du jour n'entre dans le conseil que si elle est activée.
 */
export default async function ExerciseProgressPage({ params }: { params: Promise<{ id: string }> }) {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const readiness = (await rotationState(pool, today)).readinessEnabled ? ((await getReadiness(pool, today))?.level ?? null) : null;
  const progress = await exerciseProgress(pool, (await params).id, { readiness });
  if (!progress) notFound();
  const { exercise, advice, target, sessions } = progress;
  const label = exerciseLabel(exercise);
  const unit = sessions.findLast((s) => s.load !== null)?.loadUnit ?? target?.loadUnit ?? "kg";
  const charted = sessions.filter((s) => s.load !== null);
  const step = exercise.loadStep ?? DEFAULT_STEP[unit];
  return (
    <div className="stack">
      <div>
        <p className="tiny" style={{ margin: 0 }}>
          <Link href="/sport/salle">Salle</Link> / <Link href="/sport/plan">Exercices</Link>
        </p>
        <div className="cluster" style={{ gap: 4, alignItems: "center" }}>
          <ExerciseStar id={exercise.id} label={label} starred={exercise.starred} />
          <h1 className="page-title" style={{ margin: 0 }}>
            {label}
          </h1>
        </div>
        <p className="page-intro" style={{ marginBottom: 0 }}>
          {EQUIPMENT[exercise.equipment]}
          {progress.routine ? ` · séance ${progress.routine.name}` : " · dans aucune séance de la rotation"} ·{" "}
          {progress.total === 0
            ? "aucun passage noté"
            : `${progress.total} passage${progress.total > 1 ? "s" : ""} noté${progress.total > 1 ? "s" : ""}`}
        </p>
      </div>

      <div className="g">
        <Panel id="prochaine-fois" title="Prochaine fois" span={5}>
          {advice ? (
            <div className="stack" style={{ gap: 6 }}>
              <p className="load-advice" style={{ margin: 0 }}>
                {advice.text}
              </p>
              <p style={{ margin: 0 }}>{advice.why}</p>
              {readiness && (
                <p className="tiny soft" style={{ margin: 0 }}>
                  {READINESS_LABELS[readiness]} aujourd&apos;hui : elle vient de tes mesures, calculée dans SYLAS.
                </p>
              )}
            </div>
          ) : (
            <Empty>
              Pas de conseil : cet exercice n&apos;est dans aucune séance de la rotation, il n&apos;a donc pas de cible. Ajoute-le à une
              séance dans <Link href="/sport/plan">Plan</Link>.
            </Empty>
          )}
        </Panel>

        <Panel id="charges" title={`Charge par séance (${unit})`} span={7}>
          {charted.length === 0 ? (
            <Empty>
              {sessions.length === 0 ? "Pas encore de série notée pour cet exercice." : "Exercice sans charge : rien à tracer."}
            </Empty>
          ) : (
            <LoadChart sessions={sessions} next={advice?.load ?? null} unit={unit} />
          )}
        </Panel>

        <Panel id="dernieres" title="Dernières séances" span={7}>
          {sessions.length === 0 ? (
            <Empty>Elles apparaîtront ici dès la première série notée.</Empty>
          ) : (
            <>
              <ul className="list" style={{ gap: 6 }}>
                {[...sessions].reverse().map((s) => (
                  <li key={s.workoutId} className="row" style={{ alignItems: "baseline", flexWrap: "wrap" }}>
                    <Link href={`/sport/seances/${s.workoutId}`}>
                      {formatDay(s.day)}
                      {s.load !== null && ` · ${number(s.load)} ${s.loadUnit}`}
                    </Link>
                    <span>
                      {s.amounts.join(" · ")}
                      {s.unit === "seconds" ? " s" : s.unit === "meters" ? " m" : ""}
                      {s.result && (
                        <span className={s.result === "done" ? "tiny success" : "tiny warn"}>
                          {" "}
                          {s.result === "done" ? "réussi" : "presque"}
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
              {progress.total > PROGRESS_SESSIONS && (
                <p className="tiny soft" style={{ marginBottom: 0 }}>
                  Les {PROGRESS_SESSIONS} dernières sur {progress.total}.
                </p>
              )}
            </>
          )}
        </Panel>

        <Panel id="regle" title="Comment le conseil est calculé" span={5}>
          <ul className="prose tiny" style={{ margin: 0 }}>
            <li>
              Tout réussi deux séances de suite : un cran de plus (+ {number(step)} {unit} pour cet exercice).
            </li>
            <li>Tout réussi une fois : encore une fois à cette charge.</li>
            <li>Presque réussi : même charge, pour finir toutes les répétitions.</li>
            <li>Deux séances sans tout réussir : un cran de moins, puis on remonte.</li>
            <li>Premier passage : la charge de base écrite dans la séance.</li>
            <li>Forme du jour moyenne : pas de hausse. Basse : pas de hausse et une série de moins.</li>
          </ul>
          <p className="tiny soft" style={{ marginBottom: 0 }}>
            « Réussi » : toutes les séries prévues, à la charge de travail, avec au moins les répétitions visées
            {target?.amount ? ` (${target.sets} × ${target.amount})` : ""}. Le palier se règle dans la fiche de l&apos;exercice.
          </p>
        </Panel>
      </div>
    </div>
  );
}
