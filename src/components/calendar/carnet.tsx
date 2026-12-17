"use client";

import Link from "next/link";
import { useState, type CSSProperties } from "react";
import { BusyWarning } from "../tasks/busy-warning";
import { formatDay, formatMinutes } from "../format";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

export type CarnetTask = {
  id: string;
  title: string;
  contextLabel: string | null;
  contextColor: string | null;
  estimateMinutes: number | null;
  dueOn: string | null;
};

export const TASK_MIME = "application/x-sylas-task";

/**
 * Le carnet de l'agenda (17 décembre, demande d'Alex) : les tâches qui n'ont
 * pas encore de jour, rangées dans un tiroir discret au bord de la semaine.
 * On les glisse sur la grille, ou on clique pour choisir soi-même : un jour
 * seul (« à faire ce jour-là »), ou un jour et une heure (un créneau envoyé à
 * Apple Calendar), avec l'alerte si le moment est déjà pris.
 */
export function Carnet({ tasks, today, canPlan }: { tasks: CarnetTask[]; today: string; canPlan: boolean }) {
  const [open, setOpen] = useState(false);
  const [choosing, setChoosing] = useState<string | null>(null);
  // Le message reste au niveau du carnet : la tâche placée quitte la liste aussitôt.
  const [message, setMessage] = useState("");
  const undated = tasks.filter((t) => !t.dueOn);
  const dated = tasks.filter((t) => t.dueOn);

  const item = (task: CarnetTask) => (
    <li
      key={task.id}
      className="plan-task"
      draggable={canPlan}
      onDragStart={(event) => {
        event.dataTransfer.setData(TASK_MIME, task.id);
        event.dataTransfer.effectAllowed = "copy";
      }}
    >
      <div className="plan-task-head">
        <Link href={`/taches/${task.id}`}>{task.title}</Link>
        <button
          type="button"
          className="btn small"
          aria-expanded={choosing === task.id}
          onClick={() => setChoosing((c) => (c === task.id ? null : task.id))}
        >
          Choisir<span className="sr"> une date pour « {task.title} »</span>
        </button>
      </div>
      <p className="plan-task-meta">
        {task.contextLabel && (
          <span
            className="chip"
            data-color={task.contextColor ? "" : undefined}
            style={{ "--chip": task.contextColor ?? undefined } as CSSProperties}
          >
            {task.contextLabel}
          </span>
        )}
        {task.dueOn && <span>échéance {formatDay(task.dueOn)}</span>}
        {task.estimateMinutes && <span>~{formatMinutes(task.estimateMinutes)}</span>}
      </p>
      {choosing === task.id && (
        <PlanTaskForm
          task={task}
          today={today}
          canPlan={canPlan}
          onDone={(text) => {
            setMessage(text);
            setChoosing(null);
          }}
        />
      )}
    </li>
  );

  return (
    <div className="carnet" data-open={open || undefined}>
      <button type="button" className="btn carnet-toggle" aria-expanded={open} aria-controls="carnet" onClick={() => setOpen(!open)}>
        Carnet <span className="carnet-count">{tasks.length}</span>
        <span className="sr"> tâches sans créneau</span>
      </button>
      {open && (
        <aside className="panel carnet-sheet" id="carnet" aria-labelledby="t-carnet">
          <h2 id="t-carnet" className="lbl">
            <span>Carnet</span>
            <button type="button" className="btn small" onClick={() => setOpen(false)}>
              Fermer<span className="sr"> le carnet</span>
            </button>
          </h2>
          <Feedback error="" notice={message} />
          {tasks.length === 0 ? (
            <p className="empty">Tout a déjà un jour. Bien joué.</p>
          ) : (
            <>
              <p className="tiny muted">
                {canPlan ? "Glisse une tâche sur la semaine, ou « Choisir » un jour toi-même." : "« Choisir » un jour pour chaque tâche."}
              </p>
              {undated.length > 0 && (
                <section aria-label="Sans date" className="stack" style={{ gap: 6 }}>
                  <h3 className="group-label">Sans date · {undated.length}</h3>
                  <ul className="list carnet-list">{undated.map(item)}</ul>
                </section>
              )}
              {dated.length > 0 && (
                <section aria-label="Échéance, mais pas de créneau" className="stack" style={{ gap: 6 }}>
                  <h3 className="group-label">Échéance, pas encore de créneau · {dated.length}</h3>
                  <ul className="list carnet-list">{dated.map(item)}</ul>
                </section>
              )}
            </>
          )}
        </aside>
      )}
    </div>
  );
}

/** Choisir un jour (et, si on veut, une heure) pour une tâche. */
export function PlanTaskForm({
  task,
  today,
  canPlan,
  onDone,
}: {
  task: CarnetTask;
  today: string;
  canPlan: boolean;
  onDone: (message: string) => void;
}) {
  const { busy, error, run } = useAction();
  const [date, setDate] = useState(today);
  const [time, setTime] = useState("");
  const [minutes, setMinutes] = useState(task.estimateMinutes ?? 30);
  return (
    <form
      className="plan-form"
      onSubmit={submitHandler(async () => {
        const ok = await run(() =>
          time
            ? api(`/api/tasks/${task.id}/plan`, { body: { date, time, durationMinutes: minutes } })
            : api(`/api/tasks/${task.id}`, { method: "PATCH", body: { plannedOn: date } }),
        );
        if (ok)
          onDone(time ? `« ${task.title} » placée le ${formatDay(date)} à ${time}.` : `« ${task.title} » à faire le ${formatDay(date)}.`);
      })}
    >
      <label className="field">
        <span>Jour</span>
        <input className="input" type="date" required value={date} min={today} onChange={(e) => setDate(e.target.value)} />
      </label>
      {canPlan && (
        <label className="field">
          <span>Heure (facultatif)</span>
          <input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </label>
      )}
      {canPlan && time && (
        <label className="field">
          <span>Durée (min)</span>
          <input
            className="input"
            type="number"
            min={5}
            max={720}
            step={5}
            value={minutes}
            onChange={(e) => setMinutes(Number(e.target.value) || 30)}
          />
        </label>
      )}
      {time && <BusyWarning date={date} time={time} minutes={minutes} />}
      <button type="submit" className="btn primary" disabled={busy}>
        {time ? "Placer dans l'agenda" : "À faire ce jour-là"}
      </button>
      <Feedback error={error} />
    </form>
  );
}
