import { listPlannedSessions } from "@/domains/sport/planning";
import { rotationState } from "@/domains/sport/workouts";
import { getReadiness } from "@/domains/sport/readiness-store";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { formatDay, formatDayLong, formatTime } from "@/components/format";
import { Panel } from "@/components/hud";
import { LinkManager } from "@/components/items/link-manager";
import { MuscleMap } from "@/components/sport/muscle-map";
import { PlannedSessionActions } from "@/components/sport/planned-actions";
import { WorkoutSets } from "@/components/sport/workout-sets";
import { PendingWorkoutActions, WorkoutEditor } from "@/components/sport/workout-forms";
import { listLinks } from "@/lib/items/links";
import { RELATIONS, RELATION_IDS } from "@/lib/items/relations";
import { addDays, localDate, startOfWeek } from "@/lib/time";
import { listEquipment } from "@/domains/sport/equipment";
import { exerciseLabel, formatPrescription, supersetPartner } from "@/domains/sport/exercises";
import type { Routine, RoutineSnapshot } from "@/domains/sport/plan";
import {
  feelingLabel,
  formatDistance,
  formatDuration,
  formatInteger,
  formatPace,
  SPORT_IDS,
  SPORTS,
  sportLabel,
} from "@/domains/sport/format";
import { listExercises, listRoutines } from "@/domains/sport/plan";
import { workoutPerformance } from "@/domains/sport/sets";
import { eventOfSession, plannedIsDue, sectionOfPlanned } from "@/domains/sport/planning";
import { getRunTemplate } from "@/domains/sport/run-templates";
import { formatBlocks } from "@/domains/sport/running";
import { RECORD_LABELS, type RecordKind } from "@/domains/sport/progress";
import { getWorkout, listWorkouts, visitEstimates } from "@/domains/sport/workouts";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Séance" };

const SOURCE_LABELS = {
  apple_health: "Apple Santé",
  basic_fit: "Arrivée à la salle",
  manual: "Saisie dans SYLAS",
  strava_archive: "Archive Strava",
  file: "Fichier importé",
} as const;

/**
 * Fiche d'une séance : ce qu'Apple Santé (ou la saisie) en dit, la séance de
 * la rotation, le ressenti, les notes, le matériel et les liens (un voyage,
 * une course de l'agenda…).
 */
export default async function WorkoutPage({ params }: { params: Promise<{ id: string }> }) {
  await requireOwnerPage();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const pool = getPool();
  const workout = await getWorkout(pool, id);
  if (!workout) notFound();
  const visit = workout?.status === "pending" ? (await visitEstimates(pool, [workout.id])).get(workout.id) : undefined;
  const [routines, equipment, links, library, event, runTemplate] = await Promise.all([
    listRoutines(pool),
    listEquipment(pool),
    listLinks(pool, id),
    listExercises(pool),
    eventOfSession(pool, id),
    workout.runTemplateId && !workout.runSnapshot ? getRunTemplate(pool, workout.runTemplateId) : null,
  ]);
  // Plan unique 42 : la sortie prévue (instantané une fois faite, modèle vivant avant).
  const runBlocks = workout.runSnapshot?.blocks ?? runTemplate?.blocks ?? null;
  const section = sectionOfPlanned(workout);
  const planAgain = workout.routineId
    ? `/sport/planifier?section=salle&modele=${workout.routineId}`
    : workout.runTemplateId
      ? `/sport/planifier?section=course&modele=${workout.runTemplateId}`
      : `/sport/planifier?section=${section}`;
  // Plan unique 41 : une séance faite suit son instantané ; une arrivée pas encore confirmée, le modèle vivant.
  const live = workout.routineSnapshot ? null : routines.find((r) => r.id === workout.routineId);
  const planned: RoutineSnapshot | null =
    workout.routineSnapshot ??
    (live
      ? {
          version: 1,
          routineId: live.id,
          name: live.name,
          light: workout.light,
          content: live.content,
          lightContent: live.lightContent,
          exercises: live.exercises,
        }
      : null);
  const gym = Boolean(planned) || workout.source === "basic_fit" || ["strength", "calisthenics", "hiit"].includes(workout.sport);
  // Les séances de la même semaine (lundi à dimanche) : faites, à confirmer et prévues, dans l'ordre des jours.
  const monday = startOfWeek(localDate(workout.startedAt));
  const sunday = addDays(monday, 6);
  const [logged, plannedWeek] = await Promise.all([
    listWorkouts(pool, { from: monday, to: sunday }),
    listPlannedSessions(pool, { from: monday, to: sunday }),
  ]);
  const week = [
    ...logged.map((w) => ({ id: w.id, name: w.title, at: w.startedAt, state: w.status === "done" ? "Faite" : "À confirmer" })),
    ...plannedWeek.map((p) => ({
      id: p.workoutId,
      name: p.name,
      at: p.start,
      state: p.state === "missed" ? "Prévue, pas faite" : "Prévue",
    })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
  if (!week.some((w) => w.id === id)) week.push({ id, name: workout.title, at: workout.startedAt, state: "" });

  // La forme du jour n'ajuste le conseil de charge que pour une séance d'aujourd'hui, et si Alex l'a activée.
  const today = localDate();
  const readiness =
    gym && localDate(workout.startedAt) === today && (await rotationState(pool, today)).readinessEnabled
      ? ((await getReadiness(pool, today))?.level ?? null)
      : null;
  const performance = gym && workout.status !== "planned" ? await workoutPerformance(pool, id, planned, { readiness }) : null;
  const pace = formatPace(workout.sport, workout.durationSeconds, workout.distanceM);
  const facts: [string, string][] = [
    ["Sport", `${sportLabel(workout.sport)}${workout.activityName !== sportLabel(workout.sport) ? ` (${workout.activityName})` : ""}`],
    ["Durée", formatDuration(workout.durationSeconds)],
    ...(workout.distanceM ? ([["Distance", `${formatDistance(workout.distanceM)}${pace ? ` · ${pace}` : ""}`]] as [string, string][]) : []),
    ...(workout.elevationGainM ? ([["Dénivelé", `${formatInteger(workout.elevationGainM)} m`]] as [string, string][]) : []),
    ...(workout.activeKcal ? ([["Énergie active", `${formatInteger(workout.activeKcal)} kcal`]] as [string, string][]) : []),
    ...(workout.avgHr
      ? ([["Cardio", `${workout.avgHr} bpm en moyenne${workout.maxHr ? `, ${workout.maxHr} au plus` : ""}`]] as [string, string][])
      : []),
    ...(workout.indoor !== null ? ([["Lieu", workout.indoor ? "en intérieur" : "en extérieur"]] as [string, string][]) : []),
    ...(workout.arrivedAt ? ([["Arrivée", `${workout.place ?? "salle"} à ${formatTime(workout.arrivedAt)}`]] as [string, string][]) : []),
    ...(workout.feeling ? ([["Ressenti", feelingLabel(workout.feeling)!]] as [string, string][]) : []),
    ["Source", SOURCE_LABELS[workout.source]],
  ];

  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/sport">Sport</Link> / <Link href="/sport/seances">Séances</Link>
        </p>
        <h1 className="page-title">{workout.title}</h1>
        <p className="tiny soft">
          {formatDayLong(localDate(workout.startedAt))} à {formatTime(workout.startedAt)}
          {workout.routineName && ` · séance ${workout.routineName}${workout.light ? " (allégée)" : ""}`}
          {workout.recordFlags.length > 0 &&
            ` · record : ${workout.recordFlags.map((f) => RECORD_LABELS[f as RecordKind] ?? f).join(", ")}`}
        </p>
      </div>

      {workout.status === "planned" && (
        <div className="alert" data-tone="info">
          <p style={{ marginBottom: 8 }}>
            {event?.live ? (
              <>
                Séance prévue le {formatDayLong(localDate(event.start))} à {formatTime(event.start)} :{" "}
                <Link href={`/agenda/evenements/${event.id}`}>voir le rendez-vous</Link>. La séance de ta montre viendra s&apos;y ranger.
              </>
            ) : (
              "Son rendez-vous a été supprimé de l'agenda : cette séance prévue est annulée."
            )}
          </p>
          <PlannedSessionActions
            id={workout.id}
            label={workout.title}
            canComplete={Boolean(event?.live) && plannedIsDue(event!.start)}
            inSeries={Boolean(workout.planSeriesId)}
          />
        </div>
      )}
      {workout.status !== "planned" && event && (
        <p className="tiny soft">
          Prévue dans l&apos;agenda : <Link href={`/agenda/evenements/${event.id}`}>voir le rendez-vous</Link>.
        </p>
      )}
      {runBlocks && (
        <p className="tiny">
          <b>Sortie {workout.runSnapshot ? "prévue ce jour-là" : "prévue"}</b> : {formatBlocks(runBlocks)}
        </p>
      )}

      {workout.status === "done" && (
        <p className="tiny">
          <Link href={planAgain}>Planifier de nouveau dans l&apos;agenda</Link>
        </p>
      )}

      {workout.status === "pending" && (
        <div className="alert" data-tone="warning">
          <p style={{ marginBottom: 8 }}>
            Arrivée notée par ton Raccourci : confirme la séance si tu l&apos;as faite. Une séance enregistrée par ta montre la confirme
            seule.
          </p>
          <PendingWorkoutActions id={workout.id} label={workout.title} estimateMinutes={visit?.estimate?.minutes ?? null} />
        </div>
      )}

      <div className="g">
        <Panel id="mesures" title="La séance" span={6}>
          <dl className="facts">
            {facts.map(([label, value]) => (
              <div key={label} style={{ display: "contents" }}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          {workout.notes && (
            <p className="prose" style={{ marginTop: 12 }}>
              {workout.notes}
            </p>
          )}
        </Panel>

        <Panel id="semaine" title="Cette semaine-là" span={6}>
          {/* Maquette du 30/12/2026 : les séances de la semaine, une ligne chacune, pour passer de l'une à l'autre. */}
          <ul className="list" style={{ gap: 4 }}>
            {week.map((w) => (
              <li key={w.id} className="row" style={{ alignItems: "baseline", flexWrap: "wrap" }}>
                <span>
                  <span className="tiny muted">{formatDay(localDate(w.at))} · </span>
                  {w.id === id ? <b aria-current="page">{w.name}</b> : <Link href={`/sport/seances/${w.id}`}>{w.name}</Link>}
                </span>
                <span className={w.state === "Faite" ? "tiny success" : "tiny muted"}>{w.state}</span>
              </li>
            ))}
          </ul>
        </Panel>

        {performance && (
          <Panel id="series" title="Séries" span={8}>
            <WorkoutSets
              workoutId={workout.id}
              boards={performance.exercises}
              // Ceux à étoile viennent en premier (ordre de la bibliothèque) ; l'étoile se lit aussi dans la liste.
              library={library.map((e) => ({ id: e.id, label: `${e.starred ? "★ " : ""}${exerciseLabel(e)}` }))}
            />
          </Panel>
        )}
        {performance?.muscles.source && (
          <Panel id="muscles" title="Muscles" span={4}>
            <MuscleMap id="muscles-seance" primary={performance.muscles.primary} secondary={performance.muscles.secondary} />
            <p className="tiny muted" style={{ marginTop: 8 }}>
              {performance.muscles.source === "sets" ? "D'après les séries notées." : "D'après la séance prévue : aucune série notée."}
            </p>
          </Panel>
        )}

        {workout.routineSnapshot && (
          <Panel id="prevu" title="Séance prévue ce jour-là" span={6}>
            <PlannedSession
              snapshot={workout.routineSnapshot}
              current={routines.find((r) => r.id === workout.routineSnapshot!.routineId)}
            />
          </Panel>
        )}

        <Panel id="corriger" title="Corriger" span={6}>
          <WorkoutEditor
            workout={{
              id: workout.id,
              sport: workout.sport,
              routineId: workout.routineId,
              light: workout.light,
              feeling: workout.feeling,
              notes: workout.notes,
              equipmentId: workout.equipmentId,
              durationMinutes: workout.durationSeconds ? Math.round(workout.durationSeconds / 60) : null,
              distanceKm: workout.distanceM ? Math.round(workout.distanceM / 100) / 10 : null,
              fromAppleHealth: workout.fromAppleHealth,
            }}
            sports={SPORT_IDS.map((s) => ({ id: s, label: SPORTS[s].label }))}
            routines={routines.map((r) => ({ id: r.id, label: r.name }))}
            equipment={equipment.map((e) => ({ id: e.id, label: e.name }))}
          />
        </Panel>

        <Panel id="liens" title="Liens" aside={<b>{links.length}</b>} span={12}>
          <LinkManager
            itemId={workout.id}
            links={links.map((l) => ({
              linkId: l.linkId,
              label: l.label,
              item: { id: l.item.id, title: l.item.title, kind: l.item.kind, archived: l.item.archived },
            }))}
            relations={RELATION_IDS.filter((r) => r !== "member_of").map((r) => ({ id: r, label: RELATIONS[r].label }))}
          />
        </Panel>
      </div>
    </div>
  );
}

/** Ce qu'était la séance type au moment de la séance (plan unique 40) : le modèle a pu changer depuis. */
function PlannedSession({ snapshot, current }: { snapshot: RoutineSnapshot; current: Routine | undefined }) {
  const same =
    current &&
    current.name === snapshot.name &&
    JSON.stringify(current.exercises) === JSON.stringify(snapshot.exercises) &&
    current.content === snapshot.content;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <p className="tiny soft" style={{ margin: 0 }}>
        {snapshot.name}
        {snapshot.light && " · version allégée"}
        {" · "}
        {!current ? "séance type retirée de la rotation depuis" : same ? "identique au modèle actuel" : "le modèle a changé depuis"}
      </p>
      {snapshot.exercises.length > 0 ? (
        <ol className="list" aria-label="Exercices prévus" style={{ gap: 4 }}>
          {snapshot.exercises.map((e, i) => (
            <li key={i}>
              {supersetPartner(snapshot.exercises, i) && (
                <span className="tiny" title="En superset avec l'exercice précédent">
                  <span aria-hidden="true">↔ </span>
                  <span className="sr">En superset avec l&apos;exercice précédent : </span>
                </span>
              )}
              <b>{exerciseLabel(e)}</b> <span className="soft tiny">{formatPrescription(e)}</span>
              {e.instructions && <span className="tiny muted"> · {e.instructions}</span>}
            </li>
          ))}
        </ol>
      ) : null}
      {(snapshot.light ? snapshot.lightContent : snapshot.content) && (
        <p className="prose tiny" style={{ margin: 0 }}>
          {snapshot.light ? snapshot.lightContent : snapshot.content}
        </p>
      )}
      {current && !same && (
        <p className="tiny" style={{ margin: 0 }}>
          <Link href="/sport/plan#rotation">Voir le modèle actuel</Link>
        </p>
      )}
    </div>
  );
}
