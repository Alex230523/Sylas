"use client";

import Link from "@/components/link";
import { useState, type CSSProperties, type DragEvent } from "react";
import { formatDay, formatMinutes } from "../format";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import type { PlacedTask } from "@/domains/calendar/placed";

export type CarnetTask = {
  id: string;
  title: string;
  contextLabel: string | null;
  contextColor: string | null;
  estimateMinutes: number | null;
  dueOn: string | null;
};

export const TASK_MIME = "application/x-sylas-task";
/** Une tâche de la semaine (créneau ou période de flow) qu'on remet au carnet. */
export const PLANNED_MIME = "application/x-sylas-planned-task";

/**
 * Le carnet de l'agenda (17 décembre, demande d'Alex) : les tâches qui n'ont
 * pas encore de jour, rangées dans un tiroir discret au bord de la semaine.
 * On les glisse sur la grille, ou on clique pour choisir soi-même : un jour
 * seul (« à faire ce jour-là »), ou un jour et une heure (un créneau envoyé à
 * Apple Calendar), avec l'alerte si le moment est déjà pris.
 *
 * Et dans l'autre sens : un créneau né d'une tâche, ou une tâche d'une
 * période de flow, se glisse sur le carnet pour y revenir (sans jour, ses
 * créneaux à venir retirés de l'agenda). Sans souris : « Remettre au
 * carnet » sur la page de la tâche.
 */
export function Carnet({
  tasks,
  placed = [],
  today,
  canPlan,
}: {
  tasks: CarnetTask[];
  placed?: PlacedTask[];
  today: string;
  canPlan: boolean;
}) {
  // Deux onglets (29/12/2026) : ce qui attend une place, et ce qui en a déjà une — une tâche n'est qu'à un endroit.
  const [tab, setTab] = useState<"todo" | "placed">("todo");
  const [query, setQuery] = useState("");
  const wanted = query.trim().toLocaleLowerCase("fr");
  const matches = (title: string) => !wanted || title.toLocaleLowerCase("fr").includes(wanted);
  const [open, setOpen] = useState(false);
  const [choosing, setChoosing] = useState<string | null>(null);
  // Le message reste au niveau du carnet : la tâche placée quitte la liste aussitôt.
  const [message, setMessage] = useState("");
  const [over, setOver] = useState(false);
  const back = useAction();
  const undated = tasks.filter((t) => !t.dueOn && matches(t.title));

  const accepts = (event: DragEvent<HTMLElement>) => event.dataTransfer.types.includes(PLANNED_MIME);
  const onDrop = async (event: DragEvent<HTMLElement>) => {
    if (!accepts(event)) return;
    event.preventDefault();
    setOver(false);
    let dropped: { taskId?: unknown; title?: unknown };
    try {
      dropped = JSON.parse(event.dataTransfer.getData(PLANNED_MIME)) as typeof dropped;
    } catch {
      return;
    }
    if (typeof dropped.taskId !== "string") return;
    const title = typeof dropped.title === "string" ? dropped.title : "La tâche";
    const ok = await back.run(() => api(`/api/tasks/${dropped.taskId}/plan`, { method: "DELETE" }));
    setMessage(ok ? `« ${title} » est revenue au carnet.` : "");
    // Ouvert dans les deux cas, sur « À placer » : on voit la tâche revenue, ou pourquoi elle n'a pas pu.
    setTab("todo");
    setOpen(true);
  };
  const dated = tasks.filter((t) => t.dueOn && matches(t.title));
  const placedShown = placed.filter((t) => matches(t.title));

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
    <div
      className="carnet"
      data-open={open || undefined}
      data-drop={over || undefined}
      onDragOver={(event) => {
        if (!accepts(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(event) => void onDrop(event)}
    >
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
          <div className="segmented carnet-tabs" role="tablist" aria-label="Carnet">
            <button
              type="button"
              role="tab"
              id="carnet-tab-todo"
              aria-selected={tab === "todo"}
              aria-controls="carnet-panel"
              onClick={() => setTab("todo")}
            >
              À placer · {tasks.length}
            </button>
            <button
              type="button"
              role="tab"
              id="carnet-tab-placed"
              aria-selected={tab === "placed"}
              aria-controls="carnet-panel"
              onClick={() => setTab("placed")}
            >
              Dans l&apos;agenda · {placed.length}
            </button>
          </div>
          <label className="field">
            <span className="sr">Chercher une tâche</span>
            <input
              className="input"
              type="search"
              placeholder="Chercher une tâche"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <Feedback error={back.error} notice={message} />
          <div
            id="carnet-panel"
            role="tabpanel"
            aria-labelledby={tab === "todo" ? "carnet-tab-todo" : "carnet-tab-placed"}
            className="stack"
          >
            {tab === "placed" ? (
              placed.length === 0 ? (
                <p className="empty">Aucune tâche placée à partir d&apos;aujourd&apos;hui.</p>
              ) : placedShown.length === 0 ? (
                <p className="empty">Aucune tâche placée ne contient « {query.trim()} ».</p>
              ) : (
                <>
                  <p className="tiny muted">
                    « Voir » ouvre le jour sur la tâche. La glisser ici depuis la semaine la remet dans « À placer ».
                  </p>
                  <ul className="list carnet-list" aria-label="Tâches dans l'agenda">
                    {placedShown.map((task) => (
                      <li key={task.id} className="plan-task" data-done={task.done || undefined}>
                        <div className="plan-task-head">
                          <Link href={`/taches/${task.id}`}>{task.title}</Link>
                          <Link
                            className="btn small"
                            href={`/agenda?vue=jour&jour=${task.date}#tache-${task.id}`}
                            // Déjà à l'écran (même semaine) : on l'entoure sur place, sans changer de vue. Sinon le lien
                            // ouvre son jour, où `TargetMark` l'entoure à l'arrivée.
                            onClick={(event) => {
                              const block = document.getElementById(`tache-${task.id}`);
                              if (!block) return;
                              event.preventDefault();
                              for (const el of document.querySelectorAll("[data-target]")) el.removeAttribute("data-target");
                              block.setAttribute("data-target", "");
                              block.scrollIntoView({ block: "center" });
                            }}
                          >
                            Voir<span className="sr"> « {task.title} » dans l&apos;agenda</span>
                          </Link>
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
                          <span>{placedLabel(task)}</span>
                        </p>
                      </li>
                    ))}
                  </ul>
                </>
              )
            ) : tasks.length === 0 ? (
              <p className="empty">Tout a déjà un jour. Bien joué.</p>
            ) : undated.length + dated.length === 0 ? (
              <p className="empty">Aucune tâche à placer ne contient « {query.trim()} ».</p>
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
          </div>
        </aside>
      )}
    </div>
  );
}

/** Où est une tâche placée, en une phrase courte : « mar. 5 janv. · 12:15 · créneau ». */
export function placedLabel(task: Pick<PlacedTask, "date" | "place" | "time" | "flowLabel" | "done">): string {
  const where =
    task.place === "slot"
      ? `${task.time} · créneau`
      : task.place === "flow"
        ? `période de flow « ${task.flowLabel} »`
        : "ce jour-là, sans heure";
  return `${formatDay(task.date)} · ${where}${task.done ? " · faite" : ""}`;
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
      <button type="submit" className="btn primary" disabled={busy}>
        {time ? "Placer dans l'agenda" : "À faire ce jour-là"}
      </button>
      <Feedback error={error} />
    </form>
  );
}
