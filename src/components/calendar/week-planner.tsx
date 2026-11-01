"use client";

import Link from "next/link";
import { useState, type CSSProperties, type DragEvent } from "react";
import { formatDay, formatMinutes } from "../format";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { DAY_END_HOUR, DAY_START_HOUR, layoutDay, timeAtPercent, verticalPercent } from "./layout";

/**
 * Vue semaine de l'agenda (grand écran) et liste par jour (iPhone).
 *
 * Glisser une tâche de la colonne de droite sur un jour, à la hauteur de
 * l'heure voulue, la place dans ce créneau (événement envoyé à Apple
 * Calendar et relié à la tâche). Sans souris : le bouton « Planifier » de
 * chaque tâche ouvre le même choix au clavier (WCAG 2.5.7).
 */
export type WeekSegment = {
  key: string;
  eventId: string;
  title: string;
  date: string;
  startMinutes: number;
  endMinutes: number;
  timeLabel: string;
  allDay: boolean;
  location: string | null;
  cancelled: boolean;
  pending: boolean;
  contextLabel: string | null;
  contextColor: string | null;
  calendarName: string;
};

export type SchedulableTask = {
  id: string;
  title: string;
  contextLabel: string | null;
  contextColor: string | null;
  estimateMinutes: number | null;
};

const TASK_MIME = "application/x-sylas-task";

function EventBlock({ segment, style }: { segment: WeekSegment; style?: CSSProperties }) {
  return (
    <Link
      href={`/agenda/evenements/${segment.eventId}`}
      className="event"
      data-cancelled={segment.cancelled || undefined}
      data-pending={segment.pending || undefined}
      style={{ ...style, "--chip": segment.contextColor ?? undefined } as CSSProperties}
      title={`${segment.title} · ${segment.timeLabel}${segment.location ? ` · ${segment.location}` : ""} · ${segment.calendarName}`}
    >
      <span className="event-time mono">{segment.timeLabel}</span>
      <span className="event-title">{segment.title}</span>
      {segment.pending && <span className="sr"> (envoi vers Apple Calendar en cours)</span>}
      {segment.cancelled && <span className="sr"> (annulé)</span>}
    </Link>
  );
}

export function WeekPlanner({
  days,
  today,
  segments,
  tasks,
  canPlan,
}: {
  days: string[];
  today: string;
  segments: WeekSegment[];
  tasks: SchedulableTask[];
  canPlan: boolean;
}) {
  const { busy, error, notice, run } = useAction();
  const [dropDay, setDropDay] = useState<string | null>(null);
  const [planning, setPlanning] = useState<string | null>(null);
  const hours = Array.from({ length: DAY_END_HOUR - DAY_START_HOUR }, (_, i) => DAY_START_HOUR + i);

  const plan = (taskId: string, date: string, time: string, durationMinutes?: number) =>
    run(() => api(`/api/tasks/${taskId}/plan`, { body: { date, time, durationMinutes } }), `Tâche placée le ${formatDay(date)} à ${time}.`);

  const onDrop = (date: string) => (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDropDay(null);
    const taskId = event.dataTransfer.getData(TASK_MIME);
    if (!taskId || !canPlan) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const percent = ((event.clientY - rect.top) / rect.height) * 100;
    void plan(taskId, date, timeAtPercent(percent));
  };

  return (
    <div className="planner">
      <div className="stack" style={{ minWidth: 0 }}>
        <Feedback error={error} notice={notice} />
        {/* Grand écran : grille horaire. */}
        <section className="week" aria-label="Semaine">
          {/* Les noms des jours sont repris par l'étiquette de chaque colonne pour les lecteurs d'écran. */}
          <div className="week-head" aria-hidden="true">
            <span className="week-gutter" />
            {days.map((day) => (
              <span key={day} className="week-day-name" data-today={day === today || undefined}>
                {formatDay(day)}
              </span>
            ))}
          </div>
          <div className="week-allday">
            <span className="week-gutter mono tiny muted" aria-hidden="true">
              JOURNÉE
            </span>
            {days.map((day) => (
              <div key={day} role="group" aria-label={`${formatDay(day)}, journée entière`} className="week-allday-cell">
                {segments
                  .filter((s) => s.allDay && s.date === day)
                  .map((s) => (
                    <EventBlock key={s.key} segment={s} />
                  ))}
              </div>
            ))}
          </div>
          <div className="week-body">
            <div className="week-gutter week-hours" aria-hidden="true">
              {hours.map((h) => (
                <span key={h} style={{ top: `${verticalPercent(h * 60)}%` }}>
                  {String(h).padStart(2, "0")}:00
                </span>
              ))}
            </div>
            {days.map((day) => (
              <div
                key={day}
                role="group"
                aria-label={formatDay(day)}
                className="week-col"
                data-today={day === today || undefined}
                data-drop={dropDay === day || undefined}
                onDragOver={(event) => {
                  if (!canPlan || !event.dataTransfer.types.includes(TASK_MIME)) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "copy";
                  setDropDay(day);
                }}
                onDragLeave={() => setDropDay((d) => (d === day ? null : d))}
                onDrop={onDrop(day)}
              >
                {layoutDay(segments.filter((s) => !s.allDay && s.date === day)).map((s) => {
                  const top = verticalPercent(s.startMinutes);
                  const height = Math.max(verticalPercent(Math.max(s.endMinutes, s.startMinutes + 15)) - top, 2.2);
                  return (
                    <EventBlock
                      key={s.key}
                      segment={s}
                      style={{
                        position: "absolute",
                        top: `${top}%`,
                        height: `${height}%`,
                        left: `${(s.lane / s.lanes) * 100}%`,
                        width: `${100 / s.lanes}%`,
                      }}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </section>
        {/* iPhone : liste par jour. */}
        <ol className="agenda-list" aria-label="Semaine, jour par jour">
          {days.map((day) => {
            const items = segments.filter((s) => s.date === day);
            return (
              <li key={day}>
                <h3 className="mono tiny" data-today={day === today || undefined}>
                  {formatDay(day).toUpperCase()}
                </h3>
                {items.length ? (
                  <ul className="list" style={{ gap: 6 }}>
                    {items.map((s) => (
                      <li key={s.key}>
                        <EventBlock segment={s} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="empty tiny">Rien de prévu.</p>
                )}
              </li>
            );
          })}
        </ol>
      </div>

      <aside className="panel planner-tasks" aria-labelledby="a-placer">
        <h2 id="a-placer" className="lbl">
          <span>◢ Tâches à placer</span>
          <span>{tasks.length}</span>
        </h2>
        {!canPlan && <p className="empty">Connecte Apple Calendar (Réglages › Agenda) pour placer des tâches dans la semaine.</p>}
        {canPlan && tasks.length === 0 && <p className="empty">Aucune tâche active sans créneau.</p>}
        {canPlan && tasks.length > 0 && (
          <>
            <p className="tiny muted" style={{ marginBottom: 10 }}>
              Glisse une tâche sur un jour, à l&apos;heure voulue, ou utilise « Planifier ».
            </p>
            <ul className="list" style={{ gap: 8 }}>
              {tasks.map((task) => (
                <li
                  key={task.id}
                  className="plan-task"
                  draggable
                  onDragStart={(event) => {
                    event.dataTransfer.setData(TASK_MIME, task.id);
                    event.dataTransfer.effectAllowed = "copy";
                  }}
                >
                  <div className="row" style={{ alignItems: "center" }}>
                    {task.contextLabel ? (
                      <span
                        className="chip"
                        data-color={task.contextColor ? "" : undefined}
                        style={{ "--chip": task.contextColor ?? undefined } as CSSProperties}
                      >
                        {task.contextLabel}
                      </span>
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      className="btn small"
                      aria-expanded={planning === task.id}
                      onClick={() => setPlanning((p) => (p === task.id ? null : task.id))}
                    >
                      Planifier
                    </button>
                  </div>
                  <Link href={`/taches/${task.id}`}>{task.title}</Link>
                  {task.estimateMinutes && <span className="tiny mono muted"> ~{formatMinutes(task.estimateMinutes)}</span>}
                  {planning === task.id && (
                    <form
                      className="form-grid"
                      style={{ marginTop: 8 }}
                      onSubmit={submitHandler(async (data) => {
                        const ok = await plan(task.id, String(data.get("date")), String(data.get("time")), Number(data.get("duration")));
                        if (ok) setPlanning(null);
                      })}
                    >
                      <label className="field">
                        <span>Jour</span>
                        <select className="select" name="date" defaultValue={days.includes(today) ? today : days[0]}>
                          {days.map((day) => (
                            <option key={day} value={day}>
                              {formatDay(day)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="field">
                        <span>Heure</span>
                        <input className="input" type="time" name="time" defaultValue="09:00" required />
                      </label>
                      <label className="field">
                        <span>Durée (min)</span>
                        <input
                          className="input"
                          type="number"
                          name="duration"
                          min={5}
                          max={720}
                          step={5}
                          defaultValue={task.estimateMinutes ?? 30}
                        />
                      </label>
                      <button type="submit" className="btn primary" disabled={busy} style={{ alignSelf: "end" }}>
                        Placer
                      </button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </aside>
    </div>
  );
}
