"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { describeRecurrence } from "@/domains/tasks/recurrence-rules";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { BusyWarning } from "./busy-warning";

/**
 * Fiche d'une tâche : tous ses champs, l'ajout de sous-tâches et la mise en
 * créneau dans l'agenda (alternative au glisser-déposer, utilisable au clavier).
 */
export type Option = { id: string; label: string };

export type EditableTask = {
  id: string;
  title: string;
  notes: string | null;
  status: string;
  importance: number;
  contextId: string | null;
  categoryId: string | null;
  projectId: string | null;
  dueOn: string | null;
  dueTime: string | null;
  plannedOn: string | null;
  estimateMinutes: number | null;
  waitingFor: string | null;
  heading: string | null;
  recurrence: string | null;
  recurrenceBasis: "due" | "completion" | null;
  isSubtask: boolean;
};

const STATUSES: Option[] = [
  { id: "inbox", label: "À trier" },
  { id: "todo", label: "À faire" },
  { id: "in_progress", label: "En cours" },
  { id: "waiting", label: "En attente" },
  { id: "someday", label: "Un jour peut-être" },
  { id: "done", label: "Faite" },
  { id: "cancelled", label: "Abandonnée" },
];
const IMPORTANCE: Option[] = [
  { id: "1", label: "Basse" },
  { id: "2", label: "Normale" },
  { id: "3", label: "Haute" },
  { id: "4", label: "Critique" },
];
const RECURRENCES = ["FREQ=DAILY", "FREQ=WEEKLY", "FREQ=WEEKLY;INTERVAL=2", "FREQ=MONTHLY", "FREQ=MONTHLY;INTERVAL=3", "FREQ=YEARLY"];

function text(data: FormData, name: string): string | null {
  const value = String(data.get(name) ?? "").trim();
  return value === "" ? null : value;
}

export function TaskEditor({
  task,
  contexts,
  categories,
  projects,
}: {
  task: EditableTask;
  contexts: Option[];
  categories: Option[];
  projects: Option[];
}) {
  const router = useRouter();
  const id = useId();
  const { busy, error, notice, run } = useAction();
  const recurrenceOptions = task.recurrence && !RECURRENCES.includes(task.recurrence) ? [task.recurrence, ...RECURRENCES] : RECURRENCES;

  return (
    <form
      className="stack"
      onSubmit={submitHandler((data) =>
        run(
          () =>
            api(`/api/tasks/${task.id}`, {
              method: "PATCH",
              body: {
                title: String(data.get("title") ?? ""),
                notes: text(data, "notes"),
                status: String(data.get("status")),
                importance: Number(data.get("importance")),
                contextId: text(data, "contextId"),
                categoryId: text(data, "categoryId"),
                ...(task.isSubtask ? {} : { projectId: text(data, "projectId") }),
                dueOn: text(data, "dueOn"),
                dueTime: text(data, "dueOn") ? text(data, "dueTime") : null,
                plannedOn: text(data, "plannedOn"),
                estimateMinutes: text(data, "estimateMinutes") ? Number(data.get("estimateMinutes")) : null,
                waitingFor: text(data, "waitingFor"),
                heading: text(data, "heading"),
                recurrence: text(data, "recurrence"),
                ...(text(data, "recurrence") ? { recurrenceBasis: String(data.get("recurrenceBasis")) } : {}),
              },
            }),
          "Tâche enregistrée.",
        ),
      )}
    >
      <label className="field">
        <span>Titre</span>
        <input className="input" name="title" defaultValue={task.title} required maxLength={500} />
      </label>
      <div className="form-grid">
        <label className="field">
          <span>État</span>
          <select className="select" name="status" defaultValue={task.status}>
            {STATUSES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Importance</span>
          <select className="select" name="importance" defaultValue={String(task.importance)}>
            {IMPORTANCE.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Contexte</span>
          <select className="select" name="contextId" defaultValue={task.contextId ?? ""}>
            <option value="">Aucun</option>
            {contexts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Catégorie</span>
          <select className="select" name="categoryId" defaultValue={task.categoryId ?? ""}>
            <option value="">Aucune</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        {!task.isSubtask && (
          <label className="field">
            <span>Projet</span>
            <select className="select" name="projectId" defaultValue={task.projectId ?? ""}>
              <option value="">Aucun</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          <span>Rubrique</span>
          <input className="input" name="heading" defaultValue={task.heading ?? ""} maxLength={100} placeholder="Quotidien" />
        </label>
        <label className="field">
          <span>Échéance</span>
          <input className="input" type="date" name="dueOn" defaultValue={task.dueOn ?? ""} />
        </label>
        <label className="field">
          <span>Heure</span>
          <input className="input" type="time" name="dueTime" defaultValue={task.dueTime ?? ""} />
        </label>
        <label className="field">
          <span>À faire le</span>
          <input className="input" type="date" name="plannedOn" defaultValue={task.plannedOn ?? ""} />
        </label>
        <label className="field">
          <span>Durée estimée (min)</span>
          <input className="input" type="number" name="estimateMinutes" min={1} max={1440} defaultValue={task.estimateMinutes ?? ""} />
        </label>
        <label className="field">
          <span>En attente de</span>
          <input
            className="input"
            name="waitingFor"
            defaultValue={task.waitingFor ?? ""}
            maxLength={200}
            placeholder="Garage, comptable…"
          />
        </label>
        <label className="field">
          <span>Répétition</span>
          <select className="select" name="recurrence" defaultValue={task.recurrence ?? ""} aria-describedby={`${id}-basis`}>
            <option value="">Aucune</option>
            {recurrenceOptions.map((rule) => (
              <option key={rule} value={rule}>
                {describeRecurrence(rule)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>La suivante part de</span>
          <select className="select" id={`${id}-basis`} name="recurrenceBasis" defaultValue={task.recurrenceBasis ?? "due"}>
            <option value="due">l&apos;échéance prévue</option>
            <option value="completion">du jour où elle est faite</option>
          </select>
        </label>
      </div>
      <label className="field">
        <span>Notes</span>
        <textarea className="input textarea" name="notes" defaultValue={task.notes ?? ""} maxLength={5000} rows={4} />
      </label>
      <Feedback error={error} notice={notice} />
      <div className="cluster">
        <button type="submit" className="btn primary" disabled={busy}>
          Enregistrer
        </button>
        <button
          type="button"
          className="btn danger"
          disabled={busy}
          onClick={async () => {
            if (await run(() => api(`/api/tasks/${task.id}`, { method: "DELETE" }))) router.push("/taches");
          }}
        >
          Archiver
        </button>
      </div>
    </form>
  );
}

/** Ajout d'une sous-tâche (elle hérite du projet et du contexte de sa tâche). */
export function SubtaskForm({ parentId }: { parentId: string }) {
  const { busy, error, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        if (
          await run(() => api("/api/tasks", { body: { title: String(data.get("title") ?? ""), parentTaskId: parentId, status: "todo" } }))
        )
          form.reset();
      })}
    >
      <div className="cluster" style={{ alignItems: "flex-end", flexWrap: "nowrap" }}>
        <label className="field" style={{ flex: 1 }}>
          <span>Nouvelle sous-tâche</span>
          <input className="input" name="title" required maxLength={500} />
        </label>
        <button type="submit" className="btn" disabled={busy}>
          Ajouter
        </button>
      </div>
      <Feedback error={error} />
    </form>
  );
}

/** Place la tâche dans l'agenda (événement envoyé à Apple Calendar, relié à la tâche). */
export function PlanForm({
  taskId,
  today,
  defaultMinutes,
  calendars,
}: {
  taskId: string;
  today: string;
  defaultMinutes: number;
  calendars: Option[];
}) {
  const { busy, error, notice, run } = useAction();
  const [date, setDate] = useState(today);
  const [time, setTime] = useState("09:00");
  const [minutes, setMinutes] = useState(String(defaultMinutes));
  if (!calendars.length) {
    return <p className="empty">Aucun calendrier modifiable : connecte Apple Calendar dans Réglages › Agenda.</p>;
  }
  return (
    <form
      className="stack"
      onSubmit={submitHandler((data) =>
        run(
          () =>
            api(`/api/tasks/${taskId}/plan`, {
              body: {
                date: String(data.get("date")),
                time: String(data.get("time")),
                durationMinutes: Number(data.get("duration")),
                calendarId: text(data, "calendarId"),
              },
            }),
          "Créneau ajouté à l'agenda ; il part vers Apple Calendar.",
        ),
      )}
    >
      <div className="form-grid">
        <label className="field">
          <span>Jour</span>
          <input className="input" type="date" name="date" value={date} min={today} onChange={(e) => setDate(e.target.value)} required />
        </label>
        <label className="field">
          <span>Heure</span>
          <input className="input" type="time" name="time" value={time} onChange={(e) => setTime(e.target.value)} required />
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
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
            required
          />
        </label>
        <label className="field">
          <span>Calendrier</span>
          <select className="select" name="calendarId" defaultValue="">
            <option value="">Selon le contexte</option>
            {calendars.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <BusyWarning date={date} time={time} minutes={Number(minutes) || 0} />
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          Planifier
        </button>
      </div>
    </form>
  );
}
