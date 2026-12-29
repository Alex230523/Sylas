"use client";

import { SPECIAL_DAY_LABELS, type SpecialDay } from "@/lib/special-days";
import Link from "@/components/link";
import { useState, type CSSProperties, type DragEvent, type MouseEvent, type PointerEvent } from "react";
import { addDays, zonedTimeToInstant } from "@/lib/time";
import { formatDateTime, formatDay } from "../format";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { Carnet, PLANNED_MIME, TASK_MIME, type CarnetTask } from "./carnet";
import type { PlacedTask } from "@/domains/calendar/placed";
import { useInstantValue } from "../use-instant";
import { EventDetails } from "./event-details";
import { EventWindow, rectOf } from "./event-window";
import { NewEventWindow } from "./new-event";
import { OverlapList, type OverlapView } from "./overlap-list";
import { keepBoth, OverlapPrompt } from "./overlap-prompt";
import { slotKey } from "@/lib/overlaps";
import { useGridGestures } from "./use-grid-gestures";
import {
  compactTime,
  DAY_END_HOUR,
  DAY_START_HOUR,
  eventSize,
  layoutDay,
  spanFields,
  timeAtPercent,
  verticalPercent,
  type AnchorRect,
} from "./layout";

/**
 * Vue semaine de l'agenda (grand écran) et liste par jour (iPhone).
 *
 * Glisser une tâche du carnet (tiroir discret, `carnet.tsx`) sur un jour, à
 * la hauteur de l'heure voulue, la place dans ce créneau (événement envoyé à
 * Apple Calendar et relié à la tâche). Sans souris : « Choisir » ouvre le
 * même choix au clavier (WCAG 2.5.7).
 */
export type WeekSegment = {
  key: string;
  eventId: string;
  /** La tâche d'où vient ce créneau : il se glisse vers le carnet. */
  taskId: string | null;
  /** Créneau d'une tâche déjà faite : même allure qu'une tâche, cochée ; il ne se glisse plus. */
  doneTaskId: string | null;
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
  /** Clé de l'occurrence (`slotKey`), pour les chevauchements acceptés (plan unique 15). */
  slot: string;
  /** Habitude ou sport : un chevauchement n'y est qu'un avertissement discret. */
  flexible: boolean;
  /** Le calendrier accepte les modifications. */
  writable: boolean;
  recurring: boolean;
  /** Se déplace à la souris ou au doigt (plan unique 14). */
  movable: boolean;
  /** Début (ISO) d'une date d'une série ; null pour un événement simple. */
  occurrenceStart: string | null;
  href: string;
};

export type SchedulableTask = CarnetTask;

/** Une période de flow ce jour-là, et les tâches qui y sont rangées. */
export type FlowBand = {
  key: string;
  blockId: string;
  label: string;
  date: string;
  startTime: string;
  endTime: string;
  startMinutes: number;
  endMinutes: number;
  contextColor: string | null;
  tasks: { id: string; title: string; estimateMinutes: number | null; done: boolean }[];
};

/** Fond d'une période de flow dans la grille : sous les rendez-vous, avec ses tâches en liens. */
function FlowBandBlock({ band }: { band: FlowBand }) {
  const top = verticalPercent(band.startMinutes);
  const height = verticalPercent(band.endMinutes) - top;
  return (
    <div
      className="flow-band"
      role="group"
      aria-label={`Période de flow « ${band.label} », ${band.startTime}–${band.endTime}`}
      style={{ top: `${top}%`, height: `${height}%`, "--chip": band.contextColor ?? undefined } as CSSProperties}
    >
      <span className="flow-band-label">Flow · {band.label}</span>
      {band.tasks.length > 0 && (
        <ul className="flow-band-tasks">
          {band.tasks.map((t) => (
            <li key={t.id} id={`tache-${t.id}`} data-done={t.done || undefined}>
              <Link href={`/taches/${t.id}`} onDragStart={(event) => startReturn(event, t.id, t.title)}>
                {t.title}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Ce qu'on glisse vers le carnet : la tâche, et son titre pour le message. */
function startReturn(event: DragEvent<HTMLElement>, taskId: string, title: string) {
  event.dataTransfer.setData(PLANNED_MIME, JSON.stringify({ taskId, title }));
  event.dataTransfer.effectAllowed = "move";
}

/**
 * Un rendez-vous dans la grille (plan unique 13). Un clic ouvre sa fenêtre sur
 * place (un clic avec Cmd, Ctrl ou la molette ouvre toujours la fiche) ; un
 * bloc court garde son titre sur une ligne, avec l'heure si elle tient ; le
 * détail complet apparaît au focus et dans la fenêtre au toucher.
 */
function EventBlock({
  segment,
  style,
  onOpen,
  onPointerDown,
  consumeClick,
  moving,
  anchor,
  check,
}: {
  /** Cocher la tâche depuis son bloc : l'action et son état viennent de la semaine (un seul message d'erreur). */
  check?: TaskChecker;
  segment: WeekSegment;
  /** Dans la grille seulement : le bloc porte l'ancre de sa tâche (une seule par page). */
  anchor?: boolean;
  style?: CSSProperties;
  onOpen: (segment: WeekSegment, anchor: AnchorRect) => void;
  /** Plan unique 14 : déplacer à la souris ou au doigt (appui long) ; absent dans la liste du téléphone. */
  onPointerDown?: (event: PointerEvent<HTMLAnchorElement>) => void;
  consumeClick?: () => boolean;
  moving?: boolean;
}) {
  const taskId = segment.taskId;
  // Une tâche planifiée ne ressemble pas à un rendez-vous (29/12/2026) : bloc blanc en pointillés, avec son rond.
  const kind = taskId || segment.doneTaskId ? "task" : "event";
  const size = segment.allDay ? "normal" : eventSize(segment.endMinutes - segment.startMinutes);
  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    if (consumeClick?.()) {
      event.preventDefault();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    onOpen(segment, rectOf(event.currentTarget));
  };
  const link = (
    <Link
      href={segment.href}
      className="event"
      data-kind={kind}
      data-done={segment.doneTaskId ? "" : undefined}
      data-size={size}
      data-movable={(onPointerDown && segment.movable) || undefined}
      data-moving={moving || undefined}
      onClick={open}
      onPointerDown={onPointerDown}
      // Un lien se glisse nativement (son adresse) : coupé pour un bloc qui se déplace, gardé pour une tâche (vers le carnet).
      draggable={taskId ? true : segment.movable ? false : undefined}
      onDragStart={taskId ? (event) => startReturn(event, taskId, segment.title) : undefined}
      data-cancelled={segment.cancelled || undefined}
      data-pending={segment.pending || undefined}
      // Une tâche vit dans une enveloppe qui porte sa place (et sa case) : le lien la remplit.
      style={
        (kind === "task"
          ? { ...(style ? { position: "absolute", inset: 0 } : {}), "--chip": segment.contextColor ?? undefined }
          : { ...style, "--chip": segment.contextColor ?? undefined }) as CSSProperties
      }
    >
      {size === "normal" ? (
        <span className="event-time mono">{segment.timeLabel}</span>
      ) : (
        // Court : l'heure de début, compacte, devant le titre ; très court : le titre seul (l'heure reste lue).
        <span className="event-time mono" aria-hidden={size === "tiny" || undefined}>
          {compactTime(segment.startMinutes)}
        </span>
      )}
      <span className="event-title">
        {kind === "task" && <span className="sr">{segment.doneTaskId ? "Tâche faite : " : "Tâche : "}</span>}
        {segment.title}
      </span>
      <span className="event-more">
        {size !== "normal" && <span className="sr">{segment.timeLabel}, </span>}
        {segment.location && <span>{segment.location} · </span>}
        <span>{segment.calendarName}</span>
      </span>
      {segment.pending && <span className="sr"> (envoi vers Apple Calendar en cours)</span>}
      {segment.cancelled && <span className="sr"> (annulé)</span>}
    </Link>
  );
  if (kind !== "task") return link;
  const id = taskId ?? segment.doneTaskId!;
  return (
    <span
      className="event-task"
      // « Voir » du carnet mène ici (#tache-<id>) : la tâche est entourée par :target.
      id={anchor ? `tache-${id}` : undefined}
      style={style}
    >
      {link}
      <TaskCheck taskId={id} done={Boolean(segment.doneTaskId)} title={segment.title} check={check} />
    </span>
  );
}

/** Ce que la semaine prête à chaque tâche pour se cocher : l'écriture, et si une action est en cours. */
export type TaskChecker = { toggle: (taskId: string, done: boolean) => void; busy: boolean };

/** La case d'une tâche, dans la grille comme dans la ligne « Journée » : cochée au clic, confirmée par le serveur. */
function TaskCheck({ taskId, done, title, check }: { taskId: string; done: boolean; title: string; check?: TaskChecker }) {
  const [shown, choose] = useInstantValue(done, check?.busy ?? false);
  return (
    <button
      type="button"
      className="event-check"
      aria-pressed={shown}
      aria-label={`Faite : ${title}`}
      disabled={!check}
      onClick={() => {
        choose(!shown);
        check?.toggle(taskId, !shown);
      }}
    />
  );
}

/** Une tâche « ce jour-là, sans heure » (29/12/2026) : dans la ligne « Journée », avec sa case, glissable vers le carnet. */
function DayTask({ task, anchor, check }: { task: PlacedTask; anchor?: boolean; check?: TaskChecker }) {
  return (
    <span className="event-task" id={anchor ? `tache-${task.id}` : undefined}>
      <Link
        href={`/taches/${task.id}`}
        className="event"
        data-kind="task"
        data-done={task.done ? "" : undefined}
        draggable
        onDragStart={(event) => startReturn(event, task.id, task.title)}
        style={{ "--chip": task.contextColor ?? undefined } as CSSProperties}
      >
        <span className="event-title">
          <span className="sr">{task.done ? "Tâche faite : " : "Tâche : "}</span>
          {task.title}
        </span>
      </Link>
      <TaskCheck taskId={task.id} done={task.done} title={task.title} check={check} />
    </span>
  );
}

function SpecialDays({ specials }: { specials: SpecialDay[] }) {
  if (specials.length === 0) return null;
  return (
    <ul className="special-days">
      {specials.map((d) => (
        <li key={`${d.kind}-${d.label}`} className="special-day" data-kind={d.kind}>
          {d.kind === "anniversaire" ? (
            <>Anniversaire · {d.label}</>
          ) : (
            <>
              <span className="sr">{SPECIAL_DAY_LABELS[d.kind]} : </span>
              {d.label}
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

export function WeekPlanner({
  days,
  today,
  segments,
  flows,
  tasks,
  placed = [],
  canPlan,
  calendars = [],
  overlaps = [],
  specials = [],
}: {
  days: string[];
  today: string;
  segments: WeekSegment[];
  /** Jours fériés, fêtes et anniversaires : affichés en tête de journée, jamais dans Apple Calendar. */
  specials?: SpecialDay[];
  flows: FlowBand[];
  tasks: SchedulableTask[];
  /** Les tâches déjà placées à partir d'aujourd'hui : l'onglet « Dans l'agenda » du carnet. */
  placed?: PlacedTask[];
  canPlan: boolean;
  /** Calendriers modifiables, pour créer un rendez-vous tracé sur la grille (plan unique 14). */
  calendars?: { id: string; label: string }[];
  /** Chevauchements de la semaine, gardés ou non (plan unique 15). */
  overlaps?: OverlapView[];
}) {
  const { busy, error, notice, run } = useAction();
  const check: TaskChecker = {
    busy,
    toggle: (taskId, done) => void run(() => api(`/api/tasks/${taskId}`, { method: "PATCH", body: { status: done ? "done" : "todo" } })),
  };
  // Les tâches « ce jour-là, sans heure » : dans la ligne « Journée » de leur jour.
  const dayTasks = placed.filter((t) => t.place === "day" && days.includes(t.date));
  const [dropDay, setDropDay] = useState<string | null>(null);
  // « Tout · Événements · Tâches » (29/12/2026) : un simple filtre d'affichage, rien n'est relu ni modifié.
  const [show, setShow] = useState<"all" | "events" | "tasks">("all");
  // La fenêtre d'un rendez-vous : le bloc cliqué et sa place à l'écran (plan unique 13).
  const [opened, setOpened] = useState<{ segment: WeekSegment; anchor: AnchorRect } | null>(null);
  const openEvent = (segment: WeekSegment, anchor: AnchorRect) => setOpened({ segment, anchor });
  const closeEvent = () => setOpened(null);
  // Plan unique 14 : tracer un créneau sur le vide, déplacer un rendez-vous.
  const [draftAnchor, setDraftAnchor] = useState<AnchorRect | null>(null);
  const grid = useGridGestures({
    days,
    segments,
    canCreate: canPlan && calendars.length > 0,
    onDraftReady: (_draft, anchor) => setDraftAnchor(anchor),
    onMove: (segment, fields, keep) =>
      run(
        async () => {
          await api(`/api/calendar/events/${segment.eventId}`, { method: "PATCH", body: { allDay: false, ...fields } });
          // « Garder les deux cette fois » : la paire est celle de la NOUVELLE place (plan unique 15).
          if (keep.length) {
            const moved = slotKey({
              kind: "event",
              id: segment.eventId,
              start: zonedTimeToInstant(fields.startDate, fields.startTime),
              end: zonedTimeToInstant(fields.endDate, fields.endTime),
            });
            await keepBoth(
              moved,
              keep.map((k) => ({ key: k.slot })),
            );
          }
        },
        `« ${segment.title} » déplacé au ${formatDay(fields.startDate)} à ${fields.startTime} ; il part vers Apple Calendar.`,
      ),
  });
  const closeDraft = () => {
    setDraftAnchor(null);
    grid.clearDraft();
  };
  const hours = Array.from({ length: DAY_END_HOUR - DAY_START_HOUR }, (_, i) => DAY_START_HOUR + i);

  const plan = (taskId: string, date: string, time: string, durationMinutes?: number) =>
    run(() => api(`/api/tasks/${taskId}/plan`, { body: { date, time, durationMinutes } }), `Tâche placée le ${formatDay(date)} à ${time}.`);

  const onDrop = (date: string) => (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDropDay(null);
    const taskId = event.dataTransfer.getData(TASK_MIME);
    if (!taskId) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const percent = ((event.clientY - rect.top) / rect.height) * 100;
    const time = timeAtPercent(percent);
    // Lâchée dans une période de flow : la tâche y est rangée, sans créer de rendez-vous.
    const [h, m] = time.split(":").map(Number) as [number, number];
    const band = flows.find((f) => f.date === date && h * 60 + m >= f.startMinutes && h * 60 + m < f.endMinutes);
    if (band) {
      void run(
        () => api("/api/calendar/flow/taches", { body: { taskId, blockId: band.blockId, date } }),
        `Tâche rangée dans « ${band.label} » le ${formatDay(date)}.`,
      );
      return;
    }
    if (canPlan) void plan(taskId, date, time);
  };

  return (
    <div className="planner" data-show={show}>
      <div className="stack" style={{ minWidth: 0 }}>
        <div className="segmented planner-show" role="group" aria-label="Afficher">
          {(
            [
              ["all", "Tout"],
              ["events", "Événements"],
              ["tasks", "Tâches"],
            ] as const
          ).map(([value, label]) => (
            <button key={value} type="button" aria-pressed={show === value} onClick={() => setShow(value)}>
              {label}
            </button>
          ))}
        </div>
        <Feedback error={error} notice={notice} />
        <p className="tiny soft" role="status">
          {grid.hint}
        </p>
        {grid.move?.ask && (
          <OverlapPrompt
            conflicts={grid.move.ask.map((s) => ({ title: s.title, when: s.timeLabel }))}
            onKeep={grid.keepMove}
            onMove={grid.retryMove}
            onCancel={grid.cancelMove}
          />
        )}

        {/* Grand écran : grille horaire. */}
        <section
          className="week"
          aria-label={days.length === 1 ? "Jour" : "Semaine"}
          // Une colonne en vue Jour, sept en vue 7 jours : la grille suit le nombre de jours.
          style={{ "--week-days": days.length } as CSSProperties}
        >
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
              Journée
            </span>
            {days.map((day) => (
              <div key={day} role="group" aria-label={`${formatDay(day)}, journée entière`} className="week-allday-cell">
                <SpecialDays specials={specials.filter((d) => d.date === day)} />
                {segments
                  .filter((s) => s.allDay && s.date === day)
                  .map((s) => (
                    <EventBlock key={s.key} segment={s} onOpen={openEvent} check={check} />
                  ))}
                {dayTasks
                  .filter((t) => t.date === day)
                  .map((t) => (
                    <DayTask key={t.id} task={t} anchor check={check} />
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
                ref={grid.columnRef(day)}
                role="group"
                aria-label={formatDay(day)}
                className="week-col"
                onPointerDown={grid.startDraw(day)}
                data-today={day === today || undefined}
                data-drop={dropDay === day || undefined}
                onDragOver={(event) => {
                  const accepts = canPlan || flows.some((f) => f.date === day);
                  if (!accepts || !event.dataTransfer.types.includes(TASK_MIME)) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "copy";
                  setDropDay(day);
                }}
                onDragLeave={() => setDropDay((d) => (d === day ? null : d))}
                onDrop={onDrop(day)}
              >
                {flows
                  .filter((f) => f.date === day)
                  .map((f) => (
                    <FlowBandBlock key={f.key} band={f} />
                  ))}
                {layoutDay(segments.filter((s) => !s.allDay && s.date === day)).map((s) => {
                  const top = verticalPercent(s.startMinutes);
                  const height = Math.max(verticalPercent(Math.max(s.endMinutes, s.startMinutes + 15)) - top, 2.2);
                  return (
                    <EventBlock
                      key={s.key}
                      segment={s}
                      anchor
                      check={check}
                      onOpen={openEvent}
                      onPointerDown={grid.startMove(s)}
                      consumeClick={grid.consumeClick}
                      moving={grid.move?.segment.key === s.key}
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
                {grid.draft?.date === day && <DraftGhost start={grid.draft.start} end={grid.draft.end} />}
                {grid.move?.date === day && <MoveGhost move={grid.move} />}
              </div>
            ))}
          </div>
        </section>
        {/* Sous la grille : la liste ne la pousse pas vers le bas pendant qu'on y trace ou déplace (plan unique 15). */}
        <OverlapList
          overlaps={overlaps}
          onMove={(eventId, date, button) => {
            const segment = segments.find((s) => s.eventId === eventId && s.date === date);
            if (segment) openEvent(segment, rectOf(button));
          }}
        />
        {/* iPhone : liste par jour. */}
        <ol className="agenda-list" aria-label={days.length === 1 ? "Jour" : "Semaine, jour par jour"}>
          {days.map((day) => {
            const items = segments.filter((s) => s.date === day);
            const dayFlows = flows.filter((f) => f.date === day);
            return (
              <li key={day}>
                <h3 className="mono tiny" data-today={day === today || undefined}>
                  {formatDay(day)}
                </h3>
                <SpecialDays specials={specials.filter((d) => d.date === day)} />
                {items.length || dayFlows.length || dayTasks.some((t) => t.date === day) ? (
                  <ul className="list" style={{ gap: 6 }}>
                    {dayFlows.map((f) => (
                      <li key={f.key} className="flow-line" data-kind="task">
                        <span className="mono tiny">
                          {f.startTime}–{f.endTime}
                        </span>{" "}
                        Flow · {f.label}
                        {f.tasks.length > 0 && ` : ${f.tasks.map((t) => t.title).join(", ")}`}
                      </li>
                    ))}
                    {items.map((s) => (
                      <li key={s.key} data-kind={s.taskId || s.doneTaskId ? "task" : "event"}>
                        <EventBlock segment={s} onOpen={openEvent} check={check} />
                      </li>
                    ))}
                    {dayTasks
                      .filter((t) => t.date === day)
                      .map((t) => (
                        <li key={t.id} data-kind="task">
                          <DayTask task={t} check={check} />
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

      <Carnet tasks={tasks} placed={placed} today={today} canPlan={canPlan} />

      {grid.draft && (
        <NewEventWindow
          calendars={calendars}
          anchor={grid.draft.open ? draftAnchor : null}
          slot={spanFields(grid.draft.date, grid.draft.start, grid.draft.end, (d) => addDays(d, 1))}
          onClose={closeDraft}
        />
      )}

      <EventWindow
        anchor={opened?.anchor ?? null}
        onClose={closeEvent}
        title={opened?.segment.title ?? ""}
        subtitle={
          opened && (
            <>
              {opened.segment.allDay
                ? `${formatDay(opened.segment.date)}, journée entière`
                : `${formatDay(opened.segment.date)}, ${opened.segment.timeLabel}`}
              {opened.segment.location && ` · ${opened.segment.location}`} · {opened.segment.calendarName}
              {opened.segment.cancelled && " · annulé"}
            </>
          )
        }
      >
        {opened && (
          <EventDetails
            key={opened.segment.key}
            eventId={opened.segment.eventId}
            occurrence={
              opened.segment.occurrenceStart
                ? { start: opened.segment.occurrenceStart, label: formatDateTime(new Date(opened.segment.occurrenceStart)) }
                : null
            }
            onDone={closeEvent}
          />
        )}
      </EventWindow>
    </div>
  );
}

const clock = (minutes: number) => `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const placeOf = (start: number, end: number): CSSProperties => {
  const top = verticalPercent(start);
  return { top: `${top}%`, height: `${Math.max(verticalPercent(end) - top, 1.4)}%` };
};

/** Le créneau tracé (plan unique 14) : « Nouvel événement » et ses heures, rien d'écrit encore. */
function DraftGhost({ start, end }: { start: number; end: number }) {
  return (
    <div className="slot-draft" style={placeOf(start, end)} aria-hidden="true">
      <span className="event-title">Nouvel événement</span>
      <span className="mono tiny">
        {clock(start)}–{clock(end)}
      </span>
    </div>
  );
}

/** L'aperçu d'un déplacement : la place d'arrivée, deux lignes discrètes et les deux heures. */
function MoveGhost({ move }: { move: NonNullable<ReturnType<typeof useGridGestures>["move"]> }) {
  return (
    <>
      <span className="slot-line" style={{ top: `${verticalPercent(move.start)}%` }} aria-hidden="true">
        <span className="mono">{clock(move.start)}</span>
      </span>
      <span className="slot-line" data-end="" style={{ top: `${verticalPercent(move.end)}%` }} aria-hidden="true">
        <span className="mono">{clock(move.end)}</span>
      </span>
      <div className="slot-move" data-saving={move.saving || undefined} style={placeOf(move.start, move.end)}>
        <span className="event-title">{move.segment.title}</span>
        <span className="mono tiny">
          {clock(move.start)} → {clock(move.end)}
          {move.saving && " · enregistrement…"}
        </span>
      </div>
    </>
  );
}
