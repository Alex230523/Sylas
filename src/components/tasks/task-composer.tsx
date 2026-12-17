"use client";

import { useState } from "react";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { BusyWarning } from "./busy-warning";

export type Choice = { id: string; label: string };
type Subtask = { key: number; title: string; dueOn: string; minutes: string; personId: string };

const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];
const durationLabel = (m: number) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60}` : `${m / 60} h`);

/**
 * Une tâche détaillée (17 décembre, demande d'Alex) : projet, casquette,
 * échéance avec son petit calendrier, durée, personnes requises (de Contacts),
 * notes, et des sous-tâches qui ont chacune leur date, leur durée et leur
 * personne. Seul le titre est obligatoire. La tâche se coche seule quand
 * toutes ses sous-tâches sont faites.
 */
export function TaskComposer({ projects, contexts, people }: { projects: Choice[]; contexts: Choice[]; people: Choice[] }) {
  const { busy, error, notice, run } = useAction();
  const [dueOn, setDueOn] = useState("");
  const [dueTime, setDueTime] = useState("");
  const [minutes, setMinutes] = useState("");
  const [chosen, setChosen] = useState<Choice[]>([]);
  const [subtasks, setSubtasks] = useState<Subtask[]>([]);
  const [nextKey, setNextKey] = useState(1);

  const updateSub = (key: number, patch: Partial<Subtask>) =>
    setSubtasks((list) => list.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  const reset = (form: HTMLFormElement) => {
    form.reset();
    setDueOn("");
    setDueTime("");
    setMinutes("");
    setChosen([]);
    setSubtasks([]);
  };

  return (
    <form
      className="composer"
      aria-label="Tâche détaillée"
      onSubmit={submitHandler(async (data, form) => {
        const text = (name: string) => String(data.get(name) ?? "").trim();
        const ok = await run(
          () =>
            api("/api/tasks", {
              body: {
                title: text("title"),
                notes: text("notes") || null,
                projectId: text("projectId") || null,
                contextId: text("contextId") || null,
                importance: Number(text("importance") || 2),
                dueOn: dueOn || null,
                dueTime: dueOn && dueTime ? dueTime : null,
                estimateMinutes: minutes ? Number(minutes) : null,
                people: chosen.map((p) => p.id),
                subtasks: subtasks
                  .filter((s) => s.title.trim())
                  .map((s) => ({
                    title: s.title.trim(),
                    dueOn: s.dueOn || null,
                    estimateMinutes: s.minutes ? Number(s.minutes) : null,
                    people: s.personId ? [s.personId] : [],
                  })),
              },
            }),
          "Tâche créée.",
        );
        if (ok) reset(form);
      })}
    >
      <label className="field composer-title">
        <span>Titre</span>
        <input className="input" name="title" required maxLength={500} placeholder="Préparer le dossier de subside" autoComplete="off" />
      </label>
      <div className="composer-grid">
        <label className="field">
          <span>Projet</span>
          <select className="select" name="projectId" defaultValue="">
            <option value="">Aucun</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Casquette</span>
          <select className="select" name="contextId" defaultValue="">
            <option value="">Celle du projet</option>
            {contexts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Échéance</span>
          <input className="input" type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} />
        </label>
        <label className="field">
          <span>Heure</span>
          <input className="input" type="time" value={dueTime} disabled={!dueOn} onChange={(e) => setDueTime(e.target.value)} />
        </label>
        <label className="field">
          <span>Temps requis</span>
          <select className="select" value={minutes} onChange={(e) => setMinutes(e.target.value)}>
            <option value="">Je ne sais pas</option>
            {DURATIONS.map((m) => (
              <option key={m} value={m}>
                {durationLabel(m)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Importance</span>
          <select className="select" name="importance" defaultValue="2">
            <option value="1">Basse</option>
            <option value="2">Normale</option>
            <option value="3">Haute</option>
            <option value="4">Critique</option>
          </select>
        </label>
      </div>
      {dueOn && dueTime && <BusyWarning date={dueOn} time={dueTime} minutes={Number(minutes) || 30} />}

      <PeoplePicker label="Personnes requises" people={people} chosen={chosen} onChange={setChosen} />

      <fieldset className="composer-subtasks">
        <legend>Sous-tâches</legend>
        <p className="tiny muted">Facultatives. La tâche sera faite quand toutes ses sous-tâches le seront.</p>
        {subtasks.map((s, index) => (
          <div key={s.key} className="composer-subtask">
            <label className="field">
              <span>Sous-tâche {index + 1}</span>
              <input className="input" value={s.title} maxLength={500} onChange={(e) => updateSub(s.key, { title: e.target.value })} />
            </label>
            <label className="field">
              <span>Date</span>
              <input className="input" type="date" value={s.dueOn} onChange={(e) => updateSub(s.key, { dueOn: e.target.value })} />
            </label>
            <label className="field">
              <span>Temps</span>
              <select className="select" value={s.minutes} onChange={(e) => updateSub(s.key, { minutes: e.target.value })}>
                <option value="">—</option>
                {DURATIONS.map((m) => (
                  <option key={m} value={m}>
                    {durationLabel(m)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Personne</span>
              <select className="select" value={s.personId} onChange={(e) => updateSub(s.key, { personId: e.target.value })}>
                <option value="">—</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="btn small" onClick={() => setSubtasks((list) => list.filter((x) => x.key !== s.key))}>
              Retirer<span className="sr"> la sous-tâche {index + 1}</span>
            </button>
          </div>
        ))}
        <button
          type="button"
          className="btn small"
          onClick={() => {
            setSubtasks((list) => [...list, { key: nextKey, title: "", dueOn: "", minutes: "", personId: "" }]);
            setNextKey((k) => k + 1);
          }}
        >
          + Ajouter une sous-tâche
        </button>
      </fieldset>

      <label className="field">
        <span>Notes</span>
        <textarea className="input textarea" name="notes" rows={3} maxLength={5000} />
      </label>
      <div className="cluster">
        <button type="submit" className="btn primary" disabled={busy}>
          Créer la tâche
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

/** Choisir des personnes de Contacts : une recherche, puis des étiquettes qu'on retire d'un clic. */
export function PeoplePicker({
  label,
  people,
  chosen,
  onChange,
}: {
  label: string;
  people: Choice[];
  chosen: Choice[];
  onChange: (next: Choice[]) => void;
}) {
  const [query, setQuery] = useState("");
  const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const matches = query.trim()
    ? people.filter((p) => !chosen.some((c) => c.id === p.id) && fold(p.label).includes(fold(query.trim()))).slice(0, 6)
    : [];
  return (
    <div className="people-picker">
      <label className="field">
        <span>{label}</span>
        <input
          className="input"
          type="search"
          value={query}
          placeholder={people.length ? "Chercher dans Contacts" : "Aucun contact pour l'instant"}
          disabled={!people.length}
          onChange={(e) => setQuery(e.target.value)}
          autoComplete="off"
        />
      </label>
      {matches.length > 0 && (
        <ul className="people-matches" aria-label="Contacts trouvés">
          {matches.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="btn small"
                onClick={() => {
                  onChange([...chosen, p]);
                  setQuery("");
                }}
              >
                + {p.label}
              </button>
            </li>
          ))}
        </ul>
      )}
      {chosen.length > 0 && (
        <ul className="people-chosen" aria-label={`${label} choisies`}>
          {chosen.map((p) => (
            <li key={p.id}>
              <button type="button" className="person-chip" onClick={() => onChange(chosen.filter((c) => c.id !== p.id))}>
                {p.label}
                <span aria-hidden="true">×</span>
                <span className="sr">, retirer</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
