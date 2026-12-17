"use client";

import { submitHandler } from "@/components/forms";
import {
  queueEventCreate,
  queueNoteCreate,
  queueTaskCreate,
  queueTaskUpdate,
  type OfflineState,
  type ViewEvent,
  type ViewNote,
  type ViewTask,
} from "@/domains/offline/queue";

export type Act = (change: (state: OfflineState) => OfflineState) => Promise<void>;
type Stamp = () => { id: string; now: Date };

const DAY = new Intl.DateTimeFormat("fr-BE", { weekday: "long", day: "numeric", month: "long" });
const SHORT_DAY = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "short" });
const TIME = new Intl.DateTimeFormat("fr-BE", { hour: "2-digit", minute: "2-digit" });

function text(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === "string" ? value.trim() : "";
}

/** « 2026-12-20 » → « 20 déc. », à midi pour qu'aucun décalage horaire ne change le jour. */
function shortDay(date: string): string {
  return SHORT_DAY.format(new Date(`${date}T12:00`));
}

function localDay(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function Pending() {
  return <span className="tiny mono muted">en attente</span>;
}

export function OfflineTasks({
  tasks,
  contexts,
  act,
  stamp,
}: {
  tasks: ViewTask[];
  contexts: { id: string; label: string }[];
  act: Act;
  stamp: Stamp;
}) {
  return (
    <section className="panel s12" aria-labelledby="t-hl-taches">
      <h2 id="t-hl-taches" className="lbl">
        <span>Tâches</span>
        <span>{tasks.filter((t) => t.status !== "done").length}</span>
      </h2>
      <form
        className="cluster"
        onSubmit={submitHandler(async (data, form) => {
          const title = text(data, "title");
          if (!title) return;
          const dueOn = text(data, "dueOn") || null;
          const contextId = text(data, "contextId") || null;
          await act((s) => queueTaskCreate(s, { title, dueOn, contextId }, stamp()));
          form.reset();
        })}
      >
        <label className="field offline-grow">
          <span>Nouvelle tâche</span>
          <input className="input" name="title" required maxLength={500} autoComplete="off" />
        </label>
        <label className="field">
          <span>Échéance</span>
          <input className="input" type="date" name="dueOn" />
        </label>
        {contexts.length > 0 && (
          <label className="field">
            <span>Contexte</span>
            <select className="select" name="contextId" defaultValue="">
              <option value="">Aucun</option>
              {contexts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="submit" className="btn primary">
          Ajouter
        </button>
      </form>
      {tasks.length === 0 ? (
        <p className="muted">Aucune tâche dans la copie.</p>
      ) : (
        <ul className="task-list">
          {tasks.map((task) => {
            const done = task.status === "done";
            return (
              <li key={task.id} className="task" data-done={done || undefined}>
                <button
                  type="button"
                  className="check"
                  aria-pressed={done}
                  aria-label={done ? `Remettre « ${task.title} » à faire` : `Marquer « ${task.title} » comme faite`}
                  onClick={() => void act((s) => queueTaskUpdate(s, task.id, { status: done ? "todo" : "done" }, stamp()))}
                >
                  <span aria-hidden="true">{done ? "✓" : ""}</span>
                </button>
                <div className="task-main">
                  <span className="task-title">{task.title}</span>
                  <div className="task-meta">
                    {task.contextLabel && <span className="chip">{task.contextLabel}</span>}
                    {task.dueOn && <span className="tiny mono muted">échéance {shortDay(task.dueOn)}</span>}
                    {task.pending && <Pending />}
                  </div>
                </div>
                <details className="offline-edit">
                  <summary className="btn small">Modifier</summary>
                  <form
                    className="stack"
                    onSubmit={submitHandler(async (data, form) => {
                      const title = text(data, "title");
                      if (!title) return;
                      await act((s) => queueTaskUpdate(s, task.id, { title, dueOn: text(data, "dueOn") || null }, stamp()));
                      form.closest("details")?.removeAttribute("open");
                    })}
                  >
                    <label className="field">
                      <span>Titre</span>
                      <input className="input" name="title" required maxLength={500} defaultValue={task.title} />
                    </label>
                    <label className="field">
                      <span>Échéance</span>
                      <input className="input" type="date" name="dueOn" defaultValue={task.dueOn ?? ""} />
                    </label>
                    <button type="submit" className="btn small primary">
                      Enregistrer
                    </button>
                  </form>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function OfflineAgenda({ events, act, stamp, today }: { events: ViewEvent[]; act: Act; stamp: Stamp; today: string | null }) {
  const days = new Map<string, ViewEvent[]>();
  for (const event of events) {
    const day = localDay(event.start);
    days.set(day, [...(days.get(day) ?? []), event]);
  }
  return (
    <section className="panel s6" aria-labelledby="t-hl-agenda">
      <h2 id="t-hl-agenda" className="lbl">
        <span>Agenda — 30 jours</span>
        <span>{events.length}</span>
      </h2>
      <form
        className="stack"
        onSubmit={submitHandler(async (data, form) => {
          const title = text(data, "title");
          const startDate = text(data, "startDate");
          if (!title || !startDate) return;
          const startTime = text(data, "startTime") || null;
          const durationMinutes = startTime ? Number(text(data, "durationMinutes") || 60) : null;
          await act((s) =>
            queueEventCreate(s, { title, startDate, startTime, durationMinutes, location: text(data, "location") || null }, stamp()),
          );
          form.reset();
        })}
      >
        <label className="field">
          <span>Nouvel événement</span>
          <input className="input" name="title" required maxLength={500} autoComplete="off" />
        </label>
        <div className="cluster">
          <label className="field">
            <span>Jour</span>
            <input className="input" type="date" name="startDate" required defaultValue={today ?? undefined} />
          </label>
          <label className="field">
            <span>Heure (vide : toute la journée)</span>
            <input className="input" type="time" name="startTime" />
          </label>
          <label className="field">
            <span>Durée</span>
            <select className="select" name="durationMinutes" defaultValue="60">
              <option value="30">30 min</option>
              <option value="60">1 h</option>
              <option value="90">1 h 30</option>
              <option value="120">2 h</option>
              <option value="240">4 h</option>
            </select>
          </label>
        </div>
        <label className="field">
          <span>Lieu</span>
          <input className="input" name="location" maxLength={500} />
        </label>
        <button type="submit" className="btn primary">
          Ajouter à l&apos;agenda
        </button>
      </form>
      {days.size === 0 ? (
        <p className="muted">Rien à l&apos;agenda dans la copie.</p>
      ) : (
        <div className="stack">
          {[...days].map(([day, list]) => (
            <div key={day}>
              <h3 className="offline-day">{DAY.format(new Date(`${day}T12:00`))}</h3>
              <ul className="list">
                {list.map((event) => (
                  <li key={`${event.id}-${event.start}`} className="row">
                    <span>
                      {event.title}
                      {event.location && <span className="muted"> · {event.location}</span>} {event.pending && <Pending />}
                    </span>
                    <span className="tiny mono muted">
                      {event.allDay ? "journée" : `${TIME.format(new Date(event.start))}–${TIME.format(new Date(event.end))}`}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function OfflineNotes({ notes, act, stamp }: { notes: ViewNote[]; act: Act; stamp: Stamp }) {
  return (
    <section className="panel s6" aria-labelledby="t-hl-notes">
      <h2 id="t-hl-notes" className="lbl">
        <span>Notes</span>
        <span>{notes.length}</span>
      </h2>
      <form
        className="stack"
        onSubmit={submitHandler(async (data, form) => {
          const title = text(data, "title");
          if (!title) return;
          await act((s) => queueNoteCreate(s, { title, text: text(data, "text") }, stamp()));
          form.reset();
        })}
      >
        <label className="field">
          <span>Nouvelle note</span>
          <input className="input" name="title" required maxLength={300} autoComplete="off" />
        </label>
        <label className="field">
          <span>Texte</span>
          <textarea className="input textarea" name="text" rows={4} maxLength={50_000} />
        </label>
        <button type="submit" className="btn primary">
          Ajouter la note
        </button>
      </form>
      <p className="tiny muted">Les notes existantes se lisent ici ; on les modifie en ligne, pour ne pas perdre leur mise en forme.</p>
      {notes.length === 0 ? (
        <p className="muted">Aucune note dans la copie.</p>
      ) : (
        <ul className="list">
          {notes.map((note) => (
            <li key={note.id}>
              <details className="offline-note">
                <summary>
                  {note.title || "Sans titre"} {note.pending && <Pending />}
                </summary>
                <p className="offline-note-text">{note.text || "Note vide."}</p>
              </details>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
